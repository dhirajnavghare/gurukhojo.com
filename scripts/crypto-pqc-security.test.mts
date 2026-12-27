import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  GKE2_MAGIC,
  GKPQ_MAGIC,
  decryptEnvelopeGke2,
  decryptHybridPqc,
  encryptEnvelopeGke2,
  encryptHybridPqc,
  generateHybridKemKeyPair,
  generateHybridSignKeyPair,
  generateSlhDsaKeyPair,
  loadEncryptionKeyring,
  probeCryptoCapabilities,
  signHybridPqc,
  signSlhDsa,
  verifyHybridPqc,
  verifySlhDsa,
} from "../src/lib/server/crypto-agility.ts";
import {
  hashPassword,
  isArgon2idSupported,
  needsPasswordRehash,
  verifyPassword,
} from "../src/lib/server/password.ts";
import { checkRateLimit } from "../src/lib/server/rate-limit.ts";

test("Crypto agility: GKE2 keyring rotation, cipher agility, and AAD tamper detection", () => {
  const k1 = crypto.randomBytes(32);
  const k2 = crypto.randomBytes(32);
  const plaintext = Buffer.from("sensitive-document-payload-for-gke2");

  const ctAes = encryptEnvelopeGke2(plaintext, k1, "v1", "aes-256-gcm", "tutors/t1/doc.pdf");
  const ctCha = encryptEnvelopeGke2(plaintext, k2, "v2", "chacha20-poly1305", "tutors/t1/doc.pdf");
  assert.ok(ctAes.subarray(0, 4).equals(GKE2_MAGIC));
  assert.ok(ctCha.subarray(0, 4).equals(GKE2_MAGIC));

  const ring = { activeKid: "v2", keys: new Map([["v1", k1], ["v2", k2]]) };
  assert.deepEqual(decryptEnvelopeGke2(ctAes, ring, "tutors/t1/doc.pdf"), plaintext);
  assert.deepEqual(decryptEnvelopeGke2(ctCha, ring, "tutors/t1/doc.pdf"), plaintext);

  // Wrong AAD context (moved/swapped object key) MUST fail authentication
  assert.throws(() => decryptEnvelopeGke2(ctAes, ring, "tutors/t2/other.pdf"));

  // Bit flip in ciphertext MUST fail authentication
  const tampered = Buffer.from(ctAes);
  tampered[tampered.length - 1] ^= 0x01;
  assert.throws(() => decryptEnvelopeGke2(tampered, ring, "tutors/t1/doc.pdf"));

  // Env keyring parser supports CSV & legacy DOC_ENCRYPTION_KEY
  const prevRing = process.env.DOC_ENCRYPTION_KEYRING;
  const prevKid = process.env.DOC_ENCRYPTION_ACTIVE_KID;
  const prevKey = process.env.DOC_ENCRYPTION_KEY;
  try {
    process.env.DOC_ENCRYPTION_KEYRING = `v2:${k2.toString("hex")},v1:${k1.toString("hex")}`;
    process.env.DOC_ENCRYPTION_ACTIVE_KID = "v2";
    delete process.env.DOC_ENCRYPTION_KEY;
    const loaded = loadEncryptionKeyring();
    assert.equal(loaded?.activeKid, "v2");
    assert.equal(loaded?.keys.size, 2);
  } finally {
    if (prevRing === undefined) delete process.env.DOC_ENCRYPTION_KEYRING;
    else process.env.DOC_ENCRYPTION_KEYRING = prevRing;
    if (prevKid === undefined) delete process.env.DOC_ENCRYPTION_ACTIVE_KID;
    else process.env.DOC_ENCRYPTION_ACTIVE_KID = prevKid;
    if (prevKey === undefined) delete process.env.DOC_ENCRYPTION_KEY;
    else process.env.DOC_ENCRYPTION_KEY = prevKey;
  }
});

test("Post-quantum cryptography: FIPS 203 (ML-KEM-768), FIPS 204 (ML-DSA-65), FIPS 205 (SLH-DSA)", () => {
  const caps = probeCryptoCapabilities();
  assert.equal(caps.aes256Gcm, true);
  assert.equal(caps.chacha20Poly1305, true);
  assert.equal(caps.sha3_256, true);

  if (!caps.hybridPqcReady) {
    // On Node 20/22 without OpenSSL 3.5+, hybrid PQC must fail explicitly (never fake encryption).
    assert.throws(() => generateHybridKemKeyPair());
    assert.throws(() => generateHybridSignKeyPair());
    return;
  }

  // Hybrid X25519 + ML-KEM-768 (FIPS 203) envelope encryption
  const kemKeys = generateHybridKemKeyPair();
  const data = Buffer.from("long-term-archive-pii-protected-against-hndl");
  const wrapped = encryptHybridPqc(data, kemKeys.publicKeyPem, "backup-2026");
  assert.ok(wrapped.subarray(0, 4).equals(GKPQ_MAGIC));
  assert.deepEqual(decryptHybridPqc(wrapped, kemKeys.privateKeyPem), data);

  // Tamper ciphertext -> must throw
  const badCt = Buffer.from(wrapped);
  badCt[badCt.length - 1] ^= 0xff;
  assert.throws(() => decryptHybridPqc(badCt, kemKeys.privateKeyPem));

  // Wrong key -> must throw
  const otherKem = generateHybridKemKeyPair();
  assert.throws(() => decryptHybridPqc(wrapped, otherKem.privateKeyPem));

  // Hybrid Ed25519 + ML-DSA-65 (FIPS 204) AND-composition signing
  const sigKeys = generateHybridSignKeyPair();
  const bundle = signHybridPqc(data, sigKeys.privateKeyPem);
  assert.equal(verifyHybridPqc(data, bundle, sigKeys.publicKeyPem), true);
  assert.equal(verifyHybridPqc(Buffer.from("tampered"), bundle, sigKeys.publicKeyPem), false);
  // Corrupt classical signature only -> AND composition MUST reject
  const badEd = { ...bundle, ed25519: Buffer.alloc(64, 1).toString("base64") };
  assert.equal(verifyHybridPqc(data, badEd, sigKeys.publicKeyPem), false);
  // Corrupt PQ signature only -> AND composition MUST reject
  const badPq = { ...bundle, mlDsa65: Buffer.alloc(3309, 1).toString("base64") };
  assert.equal(verifyHybridPqc(data, badPq, sigKeys.publicKeyPem), false);

  // Stateless hash-based SLH-DSA-SHA2-128s (FIPS 205)
  if (caps.slhDsaSha2_128s) {
    const slh = generateSlhDsaKeyPair();
    const sig = signSlhDsa(data, slh.privateKeyPem);
    assert.equal(verifySlhDsa(data, sig, slh.publicKeyPem), true);
    assert.equal(verifySlhDsa(Buffer.from("other"), sig, slh.publicKeyPem), false);
  }
});

test("Password agility: scrypt N=32768 upgrade, legacy N=16384 verify, and opt-in Argon2id", async () => {
  const prevAlg = process.env.PASSWORD_HASH_ALG;
  try {
    delete process.env.PASSWORD_HASH_ALG;
    const h = await hashPassword("Str0ng!Pass#2026");
    assert.match(h, /^scrypt\$32768\$8\$1\$/);
    assert.equal(await verifyPassword("Str0ng!Pass#2026", h), true);
    assert.equal(await verifyPassword("Wrong!Pass#2026", h), false);
    assert.equal(needsPasswordRehash(h), false);

    // Legacy N=16384 hash must still verify and trigger needsPasswordRehash()
    const legacySalt = crypto.randomBytes(16).toString("hex");
    const legacyDerived = crypto.scryptSync("Legacy!Pass#123", Buffer.from(legacySalt, "hex"), 64, {
      N: 16384,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
    const legacyHash = `scrypt$16384$8$1$${legacySalt}$${legacyDerived.toString("hex")}`;
    assert.equal(await verifyPassword("Legacy!Pass#123", legacyHash), true);
    assert.equal(needsPasswordRehash(legacyHash), true);

    if (isArgon2idSupported()) {
      process.env.PASSWORD_HASH_ALG = "argon2id";
      const ah = await hashPassword("Argon2!Str0ng#2026");
      assert.match(ah, /^argon2id\$19456\$2\$1\$/);
      assert.equal(await verifyPassword("Argon2!Str0ng#2026", ah), true);
      assert.equal(await verifyPassword("Wrong!Pass#2026", ah), false);
      assert.equal(needsPasswordRehash(h), true);
      assert.equal(needsPasswordRehash(ah), false);
    }
  } finally {
    if (prevAlg === undefined) delete process.env.PASSWORD_HASH_ALG;
    else process.env.PASSWORD_HASH_ALG = prevAlg;
  }
});

test("Rate-limit isolation: spoofed IP flood cannot evict account lockout buckets", () => {
  const acctKey = `pwd_login_acct:victim_${Date.now()}@example.com`;
  assert.equal(checkRateLimit(acctKey, 1, 60_000).allowed, true);
  assert.equal(checkRateLimit(acctKey, 1, 60_000).allowed, false);

  // Flood 5,200 distinct IP keys (exceeding MAX_KEYS_PER_POOL=5000)
  for (let i = 0; i < 5200; i++) {
    checkRateLimit(`pwd_login_ip:203.0.113.${i % 256}:${i}`, 10, 60_000);
  }
  // Account lockout MUST remain intact
  assert.equal(checkRateLimit(acctKey, 1, 60_000).allowed, false);
});

test("Hardening regressions: IP spoofing, OTP retention, complaint isolation, JWT body removal, backup GKB2/GKPQ", () => {
  const root = process.cwd();
  const auth = fs.readFileSync(path.join(root, "src/lib/server/auth.ts"), "utf8");
  assert.match(auth, /TRUST_CLOUDFLARE_HEADERS/);
  assert.match(auth, /net\.isIP/);
  assert.match(auth, /HASH_SECRET environment variable must be at least 32 characters/);

  const otpReq = fs.readFileSync(path.join(root, "src/app/api/v1/auth/otp/request/route.ts"), "utf8");
  assert.equal(/`[^`]*DELETE FROM otp_verifications[^`]*attempt_count[^`]*`/.test(otpReq), false);
  assert.match(otpReq, /SET verified = 1, expires_at = NOW\(3\)/);
  assert.match(otpReq, /sha256Hex\(`\$\{channel\}:\$\{destination\}`\)/);

  const otpVerify = fs.readFileSync(path.join(root, "src/app/api/v1/auth/otp/verify/route.ts"), "utf8");
  assert.equal(/DELETE FROM otp_verifications/.test(otpVerify), false);
  assert.equal(/NextResponse\.json\(\{\s*token,/.test(otpVerify), false);

  const jobs = fs.readFileSync(path.join(root, "src/lib/server/jobs.ts"), "utf8");
  assert.match(jobs, /session_token_cleanup/);
  assert.match(jobs, /created_at < DATE_SUB\(NOW\(3\), INTERVAL 1 HOUR\) AND \(expires_at < NOW\(3\) OR verified = 1\)/);

  const complaints = fs.readFileSync(path.join(root, "src/app/api/v1/complaints/route.ts"), "utf8");
  assert.match(complaints, /target_assigned_to_lead/);

  const leads = fs.readFileSync(path.join(root, "src/app/api/v1/leads/route.ts"), "utf8");
  assert.match(leads, /parsedAge === null \|\| !Number\.isFinite\(parsedAge\) \|\| parsedAge < 18/);

  for (const rel of [
    "src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts",
    "src/app/api/v1/admin/users/[id]/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(src.includes("sha256Hex("), false, `Unkeyed mobile hash still in ${rel}`);
    assert.match(src, /hmacKeyedHash\(/);
  }

  const backupSh = fs.readFileSync(path.join(root, "scripts/backup.sh"), "utf8");
  assert.equal(backupSh.includes("aes-256-cbc"), false);
  assert.match(backupSh, /VERIFY_IDENTITY/);
  assert.match(backupSh, /crypto-backup\.mjs/);

  // Test crypto-backup.mjs GKB2 end-to-end roundtrip in temp dir
  const tmpDir = fs.mkdtempSync(path.join(root, ".tmp-sec-test-"));
  try {
    const encFile = path.join(tmpDir, "dump.gkb2");
    const decFile = path.join(tmpDir, "dump.sql");
    const sample = "CREATE TABLE t (id INT); -- test backup";
    execFileSync(
      process.execPath,
      [path.join(root, "scripts/crypto-backup.mjs"), "encrypt-stdin", "--out", encFile],
      {
        input: sample,
        env: { ...process.env, BACKUP_PASSPHRASE: "unit-test-strong-passphrase-2026" },
      }
    );
    execFileSync(
      process.execPath,
      [path.join(root, "scripts/crypto-backup.mjs"), "decrypt", "--in", encFile, "--out", decFile],
      {
        env: { ...process.env, BACKUP_PASSPHRASE: "unit-test-strong-passphrase-2026" },
      }
    );
    assert.equal(fs.readFileSync(decFile, "utf8"), sample);

    // Wrong passphrase MUST fail decryption
    assert.throws(() =>
      execFileSync(
        process.execPath,
        [path.join(root, "scripts/crypto-backup.mjs"), "decrypt", "--in", encFile, "--out", path.join(tmpDir, "bad.sql")],
        {
          env: { ...process.env, BACKUP_PASSPHRASE: "wrong-passphrase-2026" },
          stdio: "ignore",
        }
      )
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
