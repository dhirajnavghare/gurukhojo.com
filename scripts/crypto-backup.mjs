#!/usr/bin/env node
/**
 * GuruKhojo Authenticated & Post-Quantum-Ready Backup Crypto CLI.
 * Zero external dependencies — uses Node.js built-in OpenSSL primitives.
 *
 * Modes:
 *   encrypt-stdin --out <file> [--passphrase-env BACKUP_PASSPHRASE | --pqc-pubkey <file>]
 *   decrypt --in <file> --out <file> [--passphrase-env BACKUP_PASSPHRASE | --pqc-privkey <file>]
 *   keygen-kem --pub <pub.json> --priv <priv.json>     (Hybrid X25519 + ML-KEM-768, FIPS 203)
 *   keygen-sig --pub <pub.json> --priv <priv.json>     (Hybrid Ed25519 + ML-DSA-65, FIPS 204)
 *   sign --in <file> --priv <priv.json> --out <sig.json>
 *   verify --in <file> --sig <sig.json> --pub <pub.json>
 *   probe                                               (Reports runtime crypto & PQC support)
 *
 * Formats:
 *   GKB2 (Passphrase mode): scrypt(N=32768, r=8, p=1) + random 32B salt + random 12B IV +
 *                           AES-256-GCM (16B auth tag) + AAD binding the full header.
 *   GKPQ (Hybrid PQC mode): X25519 + ML-KEM-768 -> HKDF-SHA256 -> AES-256-GCM (16B auth tag) + AAD.
 *                           Protects long-term backups against harvest-now-decrypt-later attacks.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const GKB2_MAGIC = Buffer.from("GKB2", "ascii");
const GKPQ_MAGIC = Buffer.from("GKPQ", "ascii");
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

function parseArgs(argv) {
  const cmd = argv[2];
  const opts = {};
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        opts[key] = next;
        i += 1;
      } else {
        opts[key] = "true";
      }
    }
  }
  return { cmd, opts };
}

function writeAtomic(filePath, buf, mode = 0o600) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  try {
    fs.writeFileSync(tmp, buf, { mode });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
    throw err;
  }
}

function probe() {
  const canGen = (t) => {
    try {
      crypto.generateKeyPairSync(t);
      return true;
    } catch {
      return false;
    }
  };
  const hasEnc = typeof crypto.encapsulate === "function" && typeof crypto.decapsulate === "function";
  return {
    node: process.version,
    openssl: process.versions.openssl,
    aes_256_gcm: crypto.getCiphers().includes("aes-256-gcm"),
    chacha20_poly1305: crypto.getCiphers().includes("chacha20-poly1305"),
    scrypt: typeof crypto.scryptSync === "function",
    argon2id: typeof crypto.argon2 === "function",
    x25519: canGen("x25519"),
    ed25519: canGen("ed25519"),
    ml_kem_768: hasEnc && canGen("ml-kem-768"),
    ml_dsa_65: canGen("ml-dsa-65"),
    slh_dsa_sha2_128s: canGen("slh-dsa-sha2-128s"),
  };
}

function readAllStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (c) => chunks.push(c));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks)));
    process.stdin.on("error", reject);
  });
}

function encryptPassphrase(plaintext, passphrase) {
  const salt = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 128 * 1024 * 1024,
  });
  const headerJson = Buffer.from(
    JSON.stringify({ v: 2, kdf: "scrypt", N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, alg: "AES-256-GCM" }),
    "utf8"
  );
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerJson.length, 0);
  const aad = Buffer.concat([GKB2_MAGIC, lenBuf, headerJson, salt]);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  key.fill(0);
  return Buffer.concat([aad, iv, tag, ct]);
}

function decryptPassphrase(payload, passphrase) {
  if (payload.length < 70 || !payload.subarray(0, 4).equals(GKB2_MAGIC)) {
    throw new Error("Input is not a valid GKB2 encrypted backup.");
  }
  const headerLen = payload.readUInt32BE(4);
  if (headerLen === 0 || headerLen > 4096 || payload.length < 8 + headerLen + 32 + 12 + 16) {
    throw new Error("Malformed GKB2 header.");
  }
  const headerEnd = 8 + headerLen;
  const header = JSON.parse(payload.subarray(8, headerEnd).toString("utf8"));
  if (header.v !== 2 || header.kdf !== "scrypt" || header.alg !== "AES-256-GCM") {
    throw new Error("Unsupported GKB2 parameters.");
  }
  const salt = payload.subarray(headerEnd, headerEnd + 32);
  const aad = payload.subarray(0, headerEnd + 32);
  const ivStart = headerEnd + 32;
  const tagStart = ivStart + 12;
  const ctStart = tagStart + 16;
  const iv = payload.subarray(ivStart, tagStart);
  const tag = payload.subarray(tagStart, ctStart);
  const ct = payload.subarray(ctStart);
  const key = crypto.scryptSync(passphrase, salt, 32, {
    N: header.N,
    r: header.r,
    p: header.p,
    maxmem: 128 * 1024 * 1024,
  });
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ct), decipher.final()]);
  key.fill(0);
  return plaintext;
}

function encryptPqc(plaintext, pubKey) {
  const caps = probe();
  if (!caps.ml_kem_768 || !caps.x25519) {
    throw new Error(`Hybrid X25519+ML-KEM-768 requires Node 24+/26+ (current ${caps.node} / OpenSSL ${caps.openssl}).`);
  }
  const eph = crypto.generateKeyPairSync("x25519");
  const xShared = crypto.diffieHellman({
    privateKey: eph.privateKey,
    publicKey: crypto.createPublicKey(pubKey.x25519),
  });
  const pqEnc = crypto.encapsulate(crypto.createPublicKey(pubKey.mlKem768));
  const salt = crypto.randomBytes(32);
  const info = Buffer.from("GKPQ-v1|X25519+ML-KEM-768|AES-256-GCM|gurukhojo-backup", "utf8");
  const dek = Buffer.from(crypto.hkdfSync("sha256", Buffer.concat([xShared, pqEnc.sharedKey]), salt, info, 32));
  const headerJson = Buffer.from(
    JSON.stringify({
      v: 1,
      alg: "X25519+ML-KEM-768+HKDF-SHA256+AES-256-GCM",
      ctx: "gurukhojo-backup",
      eph_x25519_spki: eph.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
      mlkem_ct: pqEnc.ciphertext.toString("base64"),
      hkdf_salt: salt.toString("base64"),
    }),
    "utf8"
  );
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerJson.length, 0);
  const aad = Buffer.concat([GKPQ_MAGIC, lenBuf, headerJson]);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", dek, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  dek.fill(0);
  xShared.fill(0);
  pqEnc.sharedKey.fill(0);
  return Buffer.concat([aad, iv, tag, ct]);
}

function decryptPqc(payload, privKey) {
  const caps = probe();
  if (!caps.ml_kem_768 || !caps.x25519) {
    throw new Error(`Hybrid X25519+ML-KEM-768 requires Node 24+/26+ (current ${caps.node} / OpenSSL ${caps.openssl}).`);
  }
  if (payload.length < 36 || !payload.subarray(0, 4).equals(GKPQ_MAGIC)) {
    throw new Error("Input is not a valid GKPQ encrypted backup.");
  }
  const headerLen = payload.readUInt32BE(4);
  if (headerLen === 0 || headerLen > 65536 || payload.length < 8 + headerLen + 28) {
    throw new Error("Malformed GKPQ header.");
  }
  const headerEnd = 8 + headerLen;
  const aad = payload.subarray(0, headerEnd);
  const header = JSON.parse(payload.subarray(8, headerEnd).toString("utf8"));
  const xShared = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey(privKey.x25519),
    publicKey: crypto.createPublicKey({ key: Buffer.from(header.eph_x25519_spki, "base64"), format: "der", type: "spki" }),
  });
  const pqShared = crypto.decapsulate(
    crypto.createPrivateKey(privKey.mlKem768),
    Buffer.from(header.mlkem_ct, "base64")
  );
  const salt = Buffer.from(header.hkdf_salt, "base64");
  const info = Buffer.from(`GKPQ-v1|X25519+ML-KEM-768|AES-256-GCM|${header.ctx || "gurukhojo-backup"}`, "utf8");
  const dek = Buffer.from(crypto.hkdfSync("sha256", Buffer.concat([xShared, pqShared]), salt, info, 32));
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

async function main() {
  const { cmd, opts } = parseArgs(process.argv);
  if (cmd === "probe") {
    console.log(JSON.stringify(probe(), null, 2));
    return;
  }
  if (cmd === "keygen-kem") {
    if (!opts.pub || !opts.priv) throw new Error("--pub and --priv are required.");
    const caps = probe();
    if (!caps.ml_kem_768 || !caps.x25519) throw new Error(`ML-KEM-768 unavailable on ${caps.node}.`);
    const x = crypto.generateKeyPairSync("x25519");
    const pq = crypto.generateKeyPairSync("ml-kem-768");
    const createdAt = new Date().toISOString();
    writeAtomic(opts.pub, JSON.stringify({
      version: "GKPQ-KEM-1",
      algorithm: "X25519+ML-KEM-768",
      createdAt,
      x25519: x.publicKey.export({ type: "spki", format: "pem" }).toString(),
      mlKem768: pq.publicKey.export({ type: "spki", format: "pem" }).toString(),
    }, null, 2), 0o644);
    writeAtomic(opts.priv, JSON.stringify({
      version: "GKPQ-KEM-1",
      algorithm: "X25519+ML-KEM-768",
      createdAt,
      x25519: x.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      mlKem768: pq.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    }, null, 2), 0o600);
    console.log(`Generated X25519+ML-KEM-768 key pair: ${opts.pub} / ${opts.priv}`);
    return;
  }
  if (cmd === "keygen-sig") {
    if (!opts.pub || !opts.priv) throw new Error("--pub and --priv are required.");
    const caps = probe();
    if (!caps.ml_dsa_65 || !caps.ed25519) throw new Error(`ML-DSA-65 unavailable on ${caps.node}.`);
    const ed = crypto.generateKeyPairSync("ed25519");
    const pq = crypto.generateKeyPairSync("ml-dsa-65");
    const createdAt = new Date().toISOString();
    writeAtomic(opts.pub, JSON.stringify({
      version: "GKPQ-SIG-1",
      algorithm: "Ed25519+ML-DSA-65",
      createdAt,
      ed25519: ed.publicKey.export({ type: "spki", format: "pem" }).toString(),
      mlDsa65: pq.publicKey.export({ type: "spki", format: "pem" }).toString(),
    }, null, 2), 0o644);
    writeAtomic(opts.priv, JSON.stringify({
      version: "GKPQ-SIG-1",
      algorithm: "Ed25519+ML-DSA-65",
      createdAt,
      ed25519: ed.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      mlDsa65: pq.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    }, null, 2), 0o600);
    console.log(`Generated Ed25519+ML-DSA-65 key pair: ${opts.pub} / ${opts.priv}`);
    return;
  }
  if (cmd === "encrypt-stdin") {
    if (!opts.out) throw new Error("--out is required.");
    const plaintext = await readAllStdin();
    if (plaintext.length === 0) throw new Error("Refusing to encrypt empty stdin stream.");
    let outBuf;
    if (opts["pqc-pubkey"]) {
      const pub = JSON.parse(fs.readFileSync(opts["pqc-pubkey"], "utf8"));
      outBuf = encryptPqc(plaintext, pub);
    } else {
      const envName = opts["passphrase-env"] || "BACKUP_PASSPHRASE";
      const passphrase = process.env[envName];
      if (!passphrase || passphrase.length < 16) {
        throw new Error(`${envName} must be set with at least 16 characters.`);
      }
      outBuf = encryptPassphrase(plaintext, passphrase);
    }
    writeAtomic(opts.out, outBuf, 0o600);
    return;
  }
  if (cmd === "decrypt") {
    if (!opts.in || !opts.out) throw new Error("--in and --out are required.");
    const payload = fs.readFileSync(opts.in);
    let plain;
    if (payload.subarray(0, 4).equals(GKPQ_MAGIC)) {
      if (!opts["pqc-privkey"]) throw new Error("--pqc-privkey is required for GKPQ backups.");
      plain = decryptPqc(payload, JSON.parse(fs.readFileSync(opts["pqc-privkey"], "utf8")));
    } else {
      const envName = opts["passphrase-env"] || "BACKUP_PASSPHRASE";
      const passphrase = process.env[envName];
      if (!passphrase) throw new Error(`${envName} must be set for GKB2 decryption.`);
      plain = decryptPassphrase(payload, passphrase);
    }
    writeAtomic(opts.out, plain, 0o600);
    return;
  }
  if (cmd === "sign") {
    if (!opts.in || !opts.priv || !opts.out) throw new Error("--in, --priv, --out are required.");
    const data = fs.readFileSync(opts.in);
    const priv = JSON.parse(fs.readFileSync(opts.priv, "utf8"));
    const bundle = {
      algorithm: "Ed25519+ML-DSA-65",
      sha256: crypto.createHash("sha256").update(data).digest("hex"),
      ed25519: crypto.sign(null, data, crypto.createPrivateKey(priv.ed25519)).toString("base64"),
      mlDsa65: crypto.sign(null, data, crypto.createPrivateKey(priv.mlDsa65)).toString("base64"),
      signedAt: new Date().toISOString(),
    };
    writeAtomic(opts.out, JSON.stringify(bundle, null, 2), 0o644);
    return;
  }
  if (cmd === "verify") {
    if (!opts.in || !opts.sig || !opts.pub) throw new Error("--in, --sig, --pub are required.");
    const data = fs.readFileSync(opts.in);
    const sig = JSON.parse(fs.readFileSync(opts.sig, "utf8"));
    const pub = JSON.parse(fs.readFileSync(opts.pub, "utf8"));
    const edOk = crypto.verify(null, data, crypto.createPublicKey(pub.ed25519), Buffer.from(sig.ed25519, "base64"));
    const pqOk = crypto.verify(null, data, crypto.createPublicKey(pub.mlDsa65), Buffer.from(sig.mlDsa65, "base64"));
    if (!edOk || !pqOk) {
      throw new Error(`Signature verification failed (ed25519=${edOk}, mlDsa65=${pqOk}).`);
    }
    console.log("HYBRID_SIGNATURE_VERIFIED=OK (Ed25519 + ML-DSA-65)");
    return;
  }
  throw new Error("Unknown command. Use: probe | keygen-kem | keygen-sig | encrypt-stdin | decrypt | sign | verify");
}

main().catch((err) => {
  console.error(`[CRYPTO-BACKUP ERROR] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
