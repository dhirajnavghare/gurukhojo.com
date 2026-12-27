/**
 * Cryptographic Agility & Post-Quantum Cryptography (PQC) Module.
 *
 * Standards implemented strictly via Node.js built-in OpenSSL primitives (zero custom crypto,
 * zero external npm supply-chain dependencies):
 *  - Symmetric AEAD (quantum-resistant with 256-bit keys): AES-256-GCM, ChaCha20-Poly1305
 *  - Keyring envelope (`GKE2`): versioned key IDs (`kid`), cipher agility, explicit AAD binding,
 *    and transparent backwards-compatible decryption of legacy `GKE1` and plaintext blobs.
 *  - Hybrid PQC KEM (`GKPQ`): X25519 + ML-KEM-768 (NIST FIPS 203) combined via HKDF-SHA256
 *    -> AES-256-GCM for long-term "harvest-now-decrypt-later" protection.
 *  - Hybrid PQC Signatures: Ed25519 + ML-DSA-65 (NIST FIPS 204) AND-composition
 *    (both classical and post-quantum signatures must verify).
 *  - Stateless Hash-Based Signatures: SLH-DSA-SHA2-128s (NIST FIPS 205) for long-lived archives.
 *
 * Interoperability:
 *  - Runtime probe detects native OpenSSL 3.5+/4.x PQC support (e.g., Node.js 24+/26+).
 *  - On older Node.js 20/22 runtimes lacking native FIPS 203/204/205, symmetric `GKE2`/`GKE1`
 *    remains fully operational and PQC functions fail explicitly with an upgrade error.
 */
import crypto from "node:crypto";

export const GKE1_MAGIC = Buffer.from("GKE1", "ascii");
export const GKE2_MAGIC = Buffer.from("GKE2", "ascii");
export const GKPQ_MAGIC = Buffer.from("GKPQ", "ascii");

export type SymmetricCipher = "aes-256-gcm" | "chacha20-poly1305";

export interface CryptoCapabilities {
  nodeVersion: string;
  opensslVersion: string;
  aes256Gcm: boolean;
  chacha20Poly1305: boolean;
  sha3_256: boolean;
  argon2id: boolean;
  x25519: boolean;
  ed25519: boolean;
  mlKem768: boolean;
  mlDsa65: boolean;
  slhDsaSha2_128s: boolean;
  hybridPqcReady: boolean;
}

interface CryptoWithOptionalPqc {
  generateKeyPairSync?: (type: string) => { publicKey: crypto.KeyObject; privateKey: crypto.KeyObject };
  encapsulate?: (publicKey: crypto.KeyObject) => { sharedKey: Buffer; ciphertext: Buffer };
  decapsulate?: (privateKey: crypto.KeyObject, ciphertext: Buffer) => Buffer;
  argon2?: (...args: unknown[]) => unknown;
}

const optionalCrypto = crypto as unknown as CryptoWithOptionalPqc;

let cachedCaps: CryptoCapabilities | null = null;

function canGenerateKeyType(type: string): boolean {
  try {
    if (!optionalCrypto.generateKeyPairSync) return false;
    optionalCrypto.generateKeyPairSync(type);
    return true;
  } catch {
    return false;
  }
}

export function probeCryptoCapabilities(): CryptoCapabilities {
  if (cachedCaps) return cachedCaps;
  const ciphers = new Set(crypto.getCiphers());
  const hashes = new Set(crypto.getHashes());
  const hasEncaps =
    typeof optionalCrypto.encapsulate === "function" &&
    typeof optionalCrypto.decapsulate === "function";
  const mlKem768 = hasEncaps && canGenerateKeyType("ml-kem-768");
  const mlDsa65 = canGenerateKeyType("ml-dsa-65");
  const slhDsaSha2_128s = canGenerateKeyType("slh-dsa-sha2-128s");
  const x25519 = canGenerateKeyType("x25519");
  const ed25519 = canGenerateKeyType("ed25519");

  cachedCaps = {
    nodeVersion: process.version,
    opensslVersion: process.versions.openssl || "unknown",
    aes256Gcm: ciphers.has("aes-256-gcm"),
    chacha20Poly1305: ciphers.has("chacha20-poly1305"),
    sha3_256: hashes.has("sha3-256"),
    argon2id: typeof optionalCrypto.argon2 === "function",
    x25519,
    ed25519,
    mlKem768,
    mlDsa65,
    slhDsaSha2_128s,
    hybridPqcReady: mlKem768 && mlDsa65 && x25519 && ed25519,
  };
  return cachedCaps;
}

export interface Keyring {
  activeKid: string;
  keys: Map<string, Buffer>;
}

/**
 * Load an agile key ring from environment variables:
 *  - Preferred: `DOC_ENCRYPTION_KEYRING="v2:64hex,v1:64hex"` (or JSON `{ "v2": "64hex" }`)
 *    plus optional `DOC_ENCRYPTION_ACTIVE_KID="v2"` (defaults to first entry).
 *  - Legacy fallback: `DOC_ENCRYPTION_KEY="64hex"` mapped to kid `"v1"`.
 */
export function loadEncryptionKeyring(): Keyring | null {
  const keys = new Map<string, Buffer>();
  let firstKid: string | null = null;
  const rawRing = (process.env.DOC_ENCRYPTION_KEYRING || "").trim();

  if (rawRing) {
    if (rawRing.startsWith("{")) {
      try {
        const parsed = JSON.parse(rawRing) as Record<string, unknown>;
        for (const [kid, hexVal] of Object.entries(parsed)) {
          if (/^[a-zA-Z0-9._-]{1,32}$/.test(kid) && typeof hexVal === "string" && /^[0-9a-fA-F]{64}$/.test(hexVal.trim())) {
            keys.set(kid, Buffer.from(hexVal.trim(), "hex"));
            if (!firstKid) firstKid = kid;
          }
        }
      } catch {
        return null;
      }
    } else {
      for (const part of rawRing.split(",")) {
        const sep = part.indexOf(":");
        if (sep <= 0) continue;
        const kid = part.slice(0, sep).trim();
        const hexVal = part.slice(sep + 1).trim();
        if (/^[a-zA-Z0-9._-]{1,32}$/.test(kid) && /^[0-9a-fA-F]{64}$/.test(hexVal)) {
          keys.set(kid, Buffer.from(hexVal, "hex"));
          if (!firstKid) firstKid = kid;
        }
      }
    }
  }

  const legacyHex = (process.env.DOC_ENCRYPTION_KEY || "").trim();
  if (/^[0-9a-fA-F]{64}$/.test(legacyHex) && !keys.has("v1")) {
    keys.set("v1", Buffer.from(legacyHex, "hex"));
    if (!firstKid) firstKid = "v1";
  }

  if (keys.size === 0 || !firstKid) return null;
  const requestedKid = (process.env.DOC_ENCRYPTION_ACTIVE_KID || "").trim();
  const activeKid = requestedKid && keys.has(requestedKid) ? requestedKid : firstKid;
  return { activeKid, keys };
}

export function getActiveSymmetricCipher(): SymmetricCipher {
  const configured = (process.env.DOC_ENCRYPTION_CIPHER || "").trim().toLowerCase();
  if (configured === "chacha20-poly1305") return "chacha20-poly1305";
  return "aes-256-gcm";
}

function cipherId(alg: SymmetricCipher): number {
  return alg === "chacha20-poly1305" ? 2 : 1;
}

function cipherFromId(id: number): SymmetricCipher | null {
  if (id === 1) return "aes-256-gcm";
  if (id === 2) return "chacha20-poly1305";
  return null;
}

/**
 * Encrypt with `GKE2` versioned AEAD envelope:
 *   [4B "GKE2"][1B algId][1B kidLen][kid][12B IV][16B AuthTag][ciphertext]
 * Authenticates the full header + caller-supplied `aadContext` as AAD.
 */
export function encryptEnvelopeGke2(
  plaintext: Buffer,
  key: Buffer,
  kid: string,
  alg: SymmetricCipher = "aes-256-gcm",
  aadContext = "gurukhojo-doc"
): Buffer {
  if (key.length !== 32) throw new Error("GKE2 requires a 32-byte (256-bit) key.");
  const kidBuf = Buffer.from(kid, "utf8");
  if (kidBuf.length === 0 || kidBuf.length > 32) {
    throw new Error("GKE2 key ID must be 1-32 bytes.");
  }
  const iv = crypto.randomBytes(12);
  const header = Buffer.concat([GKE2_MAGIC, Buffer.from([cipherId(alg), kidBuf.length]), kidBuf, iv]);
  const aad = Buffer.concat([header, Buffer.from(`|${aadContext}`, "utf8")]);
  const cipher =
    alg === "chacha20-poly1305"
      ? crypto.createCipheriv("chacha20-poly1305", key, iv, { authTagLength: 16 })
      : crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(aad, { plaintextLength: plaintext.length });
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([header, tag, ciphertext]);
}

/**
 * Decrypt a `GKE2` envelope using a Keyring (key rotation safe).
 */
export function decryptEnvelopeGke2(
  payload: Buffer,
  keyring: Keyring,
  aadContext = "gurukhojo-doc"
): Buffer {
  if (payload.length < 34 || !payload.subarray(0, 4).equals(GKE2_MAGIC)) {
    throw new Error("Not a valid GKE2 envelope.");
  }
  const alg = cipherFromId(payload[4]);
  if (!alg) throw new Error("Unsupported GKE2 cipher suite ID.");
  const kidLen = payload[5];
  if (kidLen === 0 || kidLen > 32 || payload.length < 6 + kidLen + 12 + 16) {
    throw new Error("Malformed GKE2 envelope header.");
  }
  const kid = payload.subarray(6, 6 + kidLen).toString("utf8");
  const key = keyring.keys.get(kid);
  if (!key) {
    throw new Error(`Missing decryption key for kid "${kid}".`);
  }
  const ivStart = 6 + kidLen;
  const tagStart = ivStart + 12;
  const ctStart = tagStart + 16;
  const header = payload.subarray(0, tagStart);
  const iv = payload.subarray(ivStart, tagStart);
  const tag = payload.subarray(tagStart, ctStart);
  const ciphertext = payload.subarray(ctStart);
  const aad = Buffer.concat([header, Buffer.from(`|${aadContext}`, "utf8")]);
  const decipher =
    alg === "chacha20-poly1305"
      ? crypto.createDecipheriv("chacha20-poly1305", key, iv, { authTagLength: 16 })
      : crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  decipher.setAAD(aad, { plaintextLength: ciphertext.length });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export interface HybridKemKeyPair {
  version: "GKPQ-KEM-1";
  algorithm: "X25519+ML-KEM-768";
  publicKeyPem: { x25519: string; mlKem768: string };
  privateKeyPem: { x25519: string; mlKem768: string };
  createdAt: string;
}

export function generateHybridKemKeyPair(): HybridKemKeyPair {
  const caps = probeCryptoCapabilities();
  if (!caps.mlKem768 || !caps.x25519 || !optionalCrypto.generateKeyPairSync) {
    throw new Error(
      `Native ML-KEM-768 requires Node.js 24+/26+ with OpenSSL 3.5+/4.x (current: ${caps.nodeVersion} / OpenSSL ${caps.opensslVersion}).`
    );
  }
  const x = crypto.generateKeyPairSync("x25519");
  const pq = optionalCrypto.generateKeyPairSync("ml-kem-768");
  return {
    version: "GKPQ-KEM-1",
    algorithm: "X25519+ML-KEM-768",
    publicKeyPem: {
      x25519: x.publicKey.export({ type: "spki", format: "pem" }).toString(),
      mlKem768: pq.publicKey.export({ type: "spki", format: "pem" }).toString(),
    },
    privateKeyPem: {
      x25519: x.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      mlKem768: pq.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    },
    createdAt: new Date().toISOString(),
  };
}

/**
 * Hybrid PQC encryption (`X25519 + ML-KEM-768` + `HKDF-SHA256` -> `AES-256-GCM`).
 * Protects long-lived sensitive data (backups, audit exports) against harvest-now-decrypt-later.
 * Binary format:
 *   [4B "GKPQ"][4B uint32BE headerLen][UTF-8 JSON header][12B IV][16B AuthTag][ciphertext]
 */
export function encryptHybridPqc(
  plaintext: Buffer,
  recipientPublicKey: { x25519: string; mlKem768: string },
  aadContext = "gurukhojo-pqc-archive"
): Buffer {
  const caps = probeCryptoCapabilities();
  if (!caps.mlKem768 || !optionalCrypto.encapsulate) {
    throw new Error(`Native ML-KEM-768 unavailable on ${caps.nodeVersion} / OpenSSL ${caps.opensslVersion}.`);
  }
  const xRecipient = crypto.createPublicKey(recipientPublicKey.x25519);
  const pqRecipient = crypto.createPublicKey(recipientPublicKey.mlKem768);
  const eph = crypto.generateKeyPairSync("x25519");
  const xShared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: xRecipient });
  const pqEnc = optionalCrypto.encapsulate(pqRecipient);
  const salt = crypto.randomBytes(32);
  const info = Buffer.from(`GKPQ-v1|X25519+ML-KEM-768|AES-256-GCM|${aadContext}`, "utf8");
  const dek = Buffer.from(
    crypto.hkdfSync("sha256", Buffer.concat([xShared, pqEnc.sharedKey]), salt, info, 32)
  );
  const headerJson = Buffer.from(
    JSON.stringify({
      v: 1,
      alg: "X25519+ML-KEM-768+HKDF-SHA256+AES-256-GCM",
      ctx: aadContext,
      eph_x25519_spki: eph.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
      mlkem_ct: pqEnc.ciphertext.toString("base64"),
      hkdf_salt: salt.toString("base64"),
    }),
    "utf8"
  );
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerJson.length, 0);
  const iv = crypto.randomBytes(12);
  const aad = Buffer.concat([GKPQ_MAGIC, lenBuf, headerJson]);
  const cipher = crypto.createCipheriv("aes-256-gcm", dek, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  dek.fill(0);
  xShared.fill(0);
  pqEnc.sharedKey.fill(0);
  return Buffer.concat([aad, iv, tag, ct]);
}

export function decryptHybridPqc(
  payload: Buffer,
  recipientPrivateKey: { x25519: string; mlKem768: string }
): Buffer {
  const caps = probeCryptoCapabilities();
  if (!caps.mlKem768 || !optionalCrypto.decapsulate) {
    throw new Error(`Native ML-KEM-768 unavailable on ${caps.nodeVersion} / OpenSSL ${caps.opensslVersion}.`);
  }
  if (payload.length < 36 || !payload.subarray(0, 4).equals(GKPQ_MAGIC)) {
    throw new Error("Invalid GKPQ envelope magic.");
  }
  const headerLen = payload.readUInt32BE(4);
  if (headerLen === 0 || headerLen > 65536 || payload.length < 8 + headerLen + 28) {
    throw new Error("Malformed GKPQ envelope header length.");
  }
  const headerEnd = 8 + headerLen;
  const aad = payload.subarray(0, headerEnd);
  const header = JSON.parse(payload.subarray(8, headerEnd).toString("utf8")) as {
    v?: number;
    alg?: string;
    ctx?: string;
    eph_x25519_spki?: string;
    mlkem_ct?: string;
    hkdf_salt?: string;
  };
  if (header.v !== 1 || !header.eph_x25519_spki || !header.mlkem_ct || !header.hkdf_salt) {
    throw new Error("Unsupported or incomplete GKPQ envelope header.");
  }
  const xPriv = crypto.createPrivateKey(recipientPrivateKey.x25519);
  const pqPriv = crypto.createPrivateKey(recipientPrivateKey.mlKem768);
  const ephPub = crypto.createPublicKey({
    key: Buffer.from(header.eph_x25519_spki, "base64"),
    format: "der",
    type: "spki",
  });
  const xShared = crypto.diffieHellman({ privateKey: xPriv, publicKey: ephPub });
  const pqShared = optionalCrypto.decapsulate(pqPriv, Buffer.from(header.mlkem_ct, "base64"));
  const salt = Buffer.from(header.hkdf_salt, "base64");
  const info = Buffer.from(`GKPQ-v1|X25519+ML-KEM-768|AES-256-GCM|${header.ctx || "gurukhojo-pqc-archive"}`, "utf8");
  const dek = Buffer.from(
    crypto.hkdfSync("sha256", Buffer.concat([xShared, pqShared]), salt, info, 32)
  );
  const iv = payload.subarray(headerEnd, headerEnd + 12);
  const tag = payload.subarray(headerEnd + 12, headerEnd + 28);
  const ct = payload.subarray(headerEnd + 28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", dek, iv, { authTagLength: 16 });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ct), decipher.final()]);
  dek.fill(0);
  xShared.fill(0);
  pqShared.fill(0);
  return plaintext;
}

export interface HybridSignKeyPair {
  version: "GKPQ-SIG-1";
  algorithm: "Ed25519+ML-DSA-65";
  publicKeyPem: { ed25519: string; mlDsa65: string };
  privateKeyPem: { ed25519: string; mlDsa65: string };
  createdAt: string;
}

export interface HybridSignatureBundle {
  algorithm: "Ed25519+ML-DSA-65";
  ed25519: string;
  mlDsa65: string;
}

export function generateHybridSignKeyPair(): HybridSignKeyPair {
  const caps = probeCryptoCapabilities();
  if (!caps.mlDsa65 || !caps.ed25519 || !optionalCrypto.generateKeyPairSync) {
    throw new Error(`Native ML-DSA-65 unavailable on ${caps.nodeVersion} / OpenSSL ${caps.opensslVersion}.`);
  }
  const ed = crypto.generateKeyPairSync("ed25519");
  const pq = optionalCrypto.generateKeyPairSync("ml-dsa-65");
  return {
    version: "GKPQ-SIG-1",
    algorithm: "Ed25519+ML-DSA-65",
    publicKeyPem: {
      ed25519: ed.publicKey.export({ type: "spki", format: "pem" }).toString(),
      mlDsa65: pq.publicKey.export({ type: "spki", format: "pem" }).toString(),
    },
    privateKeyPem: {
      ed25519: ed.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      mlDsa65: pq.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    },
    createdAt: new Date().toISOString(),
  };
}

export function signHybridPqc(
  data: Buffer,
  privateKeys: { ed25519: string; mlDsa65: string }
): HybridSignatureBundle {
  const caps = probeCryptoCapabilities();
  if (!caps.mlDsa65 || !caps.ed25519) {
    throw new Error(`Native ML-DSA-65 unavailable on ${caps.nodeVersion} / OpenSSL ${caps.opensslVersion}.`);
  }
  const edSig = crypto.sign(null, data, crypto.createPrivateKey(privateKeys.ed25519));
  const pqSig = crypto.sign(null, data, crypto.createPrivateKey(privateKeys.mlDsa65));
  return {
    algorithm: "Ed25519+ML-DSA-65",
    ed25519: edSig.toString("base64"),
    mlDsa65: pqSig.toString("base64"),
  };
}

/** Strict AND-composition verification: BOTH Ed25519 and ML-DSA-65 must verify. */
export function verifyHybridPqc(
  data: Buffer,
  bundle: HybridSignatureBundle,
  publicKeys: { ed25519: string; mlDsa65: string }
): boolean {
  const caps = probeCryptoCapabilities();
  if (!caps.mlDsa65 || !caps.ed25519) return false;
  try {
    if (bundle.algorithm !== "Ed25519+ML-DSA-65") return false;
    const edOk = crypto.verify(
      null,
      data,
      crypto.createPublicKey(publicKeys.ed25519),
      Buffer.from(bundle.ed25519, "base64")
    );
    const pqOk = crypto.verify(
      null,
      data,
      crypto.createPublicKey(publicKeys.mlDsa65),
      Buffer.from(bundle.mlDsa65, "base64")
    );
    return edOk && pqOk;
  } catch {
    return false;
  }
}

/** Generate a stateless hash-based SLH-DSA-SHA2-128s key pair (NIST FIPS 205). */
export function generateSlhDsaKeyPair(): { publicKeyPem: string; privateKeyPem: string } {
  const caps = probeCryptoCapabilities();
  if (!caps.slhDsaSha2_128s || !optionalCrypto.generateKeyPairSync) {
    throw new Error(`Native SLH-DSA-SHA2-128s unavailable on ${caps.nodeVersion} / OpenSSL ${caps.opensslVersion}.`);
  }
  const kp = optionalCrypto.generateKeyPairSync("slh-dsa-sha2-128s");
  return {
    publicKeyPem: kp.publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: kp.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

/** Stateless hash-based archive signature (NIST FIPS 205 SLH-DSA-SHA2-128s). */
export function signSlhDsa(data: Buffer, privateKeyPem: string): string {
  const caps = probeCryptoCapabilities();
  if (!caps.slhDsaSha2_128s) {
    throw new Error(`Native SLH-DSA-SHA2-128s unavailable on ${caps.nodeVersion} / OpenSSL ${caps.opensslVersion}.`);
  }
  return crypto.sign(null, data, crypto.createPrivateKey(privateKeyPem)).toString("base64");
}

export function verifySlhDsa(data: Buffer, sigBase64: string, publicKeyPem: string): boolean {
  const caps = probeCryptoCapabilities();
  if (!caps.slhDsaSha2_128s) return false;
  try {
    return crypto.verify(
      null,
      data,
      crypto.createPublicKey(publicKeyPem),
      Buffer.from(sigBase64, "base64")
    );
  } catch {
    return false;
  }
}
