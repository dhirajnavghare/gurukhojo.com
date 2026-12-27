# GuruKhojo — Post-Quantum Cryptography (PQC) Readiness Assessment

**Assessment Date:** 2026-12-27  
**NIST Standards Covered:** FIPS 203 (`ML-KEM`), FIPS 204 (`ML-DSA`), FIPS 205 (`SLH-DSA`)

> **Honest Status:** GuruKhojo is **PQC-Ready at the Application Crypto Layer (Hybrid `GKPQ` / `Ed25519+ML-DSA-65` / `SLH-DSA` implemented and verified on Node.js `v26.13.0` / `OpenSSL 4.1.0`)**, **NOT** yet fully end-to-end quantum-safe in production because external hosting TLS termination (Hostinger/Cloudflare), MySQL transport TLS, SMTP/MSG91 provider TLS, and Node 22 CI/hosting runtimes do not yet guarantee PQC end-to-end.

---

## 1. Runtime Capability Probe (Actual Measured Output)

Running `node scripts/crypto-backup.mjs probe` on this workspace (`Node.js v26.13.0`, `OpenSSL 4.1.0`):

| Primitive / Standard | Status on Node `v26.13.0` / OpenSSL `4.1.0` | Expected on Node `20.x` / `22.x` |
|---|---|---|
| `AES-256-GCM` (quantum-resistant symmetric AEAD) | **Supported** | Supported |
| `ChaCha20-Poly1305` (agile alternative AEAD) | **Supported** | Supported |
| `SHA-3` / `SHA-256` / `HKDF-SHA256` | **Supported** | Supported |
| `scrypt` (`N=32768, r=8, p=1`) | **Supported** (default) | Supported |
| `Argon2id` (native `crypto.argon2`) | **Supported** (opt-in `PASSWORD_HASH_ALG=argon2id`) | Unavailable (Node `< 24.7`) |
| `X25519` + `ML-KEM-768` (**FIPS 203**) | **Supported** (`ct=1088B`, `ss=32B`) | Unavailable (fails explicitly) |
| `Ed25519` + `ML-DSA-65` (**FIPS 204**) | **Supported** (`sig=3309B`) | Unavailable (fails explicitly) |
| `SLH-DSA-SHA2-128s` (**FIPS 205**) | **Supported** (`sig=7856B`) | Unavailable (fails explicitly) |

No custom cryptography and zero third-party npm crypto dependencies were introduced — every primitive delegates directly to Node.js built-in OpenSSL implementations.

---

## 2. Quantum Risk Classification of Existing Components

| Component | Current Algorithm | Shor's Algorithm (Asymmetric) | Grover's Algorithm (Symmetric/Hash) | Verdict & Action |
|---|---|---|---|---|
| Private document encryption (`storage.ts`) | `GKE2` (`AES-256-GCM` or `ChaCha20-Poly1305`, 256-bit key, AAD) | Not vulnerable | Effective ~128-bit security — **safe** | Keep 256-bit AEAD; configure `DOC_ENCRYPTION_KEYRING` for rotation |
| Long-term DB & document backups (`backup.sh`) | `GKB2` (`AES-256-GCM` + `scrypt N=32768`) or **`GKPQ` (`X25519 + ML-KEM-768` + `HKDF-SHA256` + `AES-256-GCM`)** | **Protected in `GKPQ` mode** (hybrid KEM prevents HNDL) | Safe (256-bit DEK) | Switch Hostinger backup cron to `BACKUP_PQC_PUBLIC_KEY_FILE` once running Node 24+/26+ |
| Backup/SBOM/Audit archive signatures | **`Ed25519 + ML-DSA-65` (FIPS 204)** AND-composition + optional **`SLH-DSA-SHA2-128s` (FIPS 205)** | **Protected** (both classical & PQ must verify) | Safe | Generate offline signing key pair (`keygen-sig`), store private key off-host |
| Session JWTs (`auth.ts`) | `HS256` (`HMAC-SHA256`, 256-bit secret, 24h TTL) | Not vulnerable | Safe (short-lived symmetric MAC) | Does **not** need RSA/ECDSA replacement; rotate `JWT_SECRET` periodically |
| OTP & mobile hashes (`auth.ts`, `auth-crypto.ts`) | Keyed `HMAC-SHA256` + random 16B salt | Not vulnerable | Safe (256-bit key) | Set distinct 32+ char `HASH_SECRET` |
| Password hashes (`password.ts`) | `scrypt` (`N=32768, r=8, p=1`) / opt-in `Argon2id` | Not vulnerable | Safe (memory-hard KDF) | Optionally enable `PASSWORD_HASH_ALG=argon2id` after Node 24+/26+ upgrade |
| **External HTTPS / Edge TLS** | Hostinger / Cloudflare managed TLS | **Vulnerable to HNDL if classical-only `X25519`/RSA** | TLS 1.3 symmetric ciphers safe | Place `gurukhojo.com` behind Cloudflare (supports hybrid `X25519MLKEM768` TLS 1.3) or verify Hostinger OpenSSL 3.5+ support |
| **MySQL / SMTP / MSG91 Transit TLS** | Provider-managed TLS (`MYSQL_SSL=true`, `requireTLS`) | **Dependent on external provider** | Safe with AES-256-GCM/ChaCha20 | Track provider roadmaps for `X25519MLKEM768` TLS 1.3 |

---

## 3. Harvest-Now-Decrypt-Later (HNDL) Mitigations
1. **Backups (highest long-term value):** Generate an offline `X25519 + ML-KEM-768` key pair on a trusted machine running Node 24+/26+:
   ```bash
   node scripts/crypto-backup.mjs keygen-kem --pub backup-kem-pub.json --priv backup-kem-priv.json
   ```
   Upload **only** `backup-kem-pub.json` to Hostinger, keep `backup-kem-priv.json` strictly offline in encrypted cold storage, and set `BACKUP_PQC_PUBLIC_KEY_FILE`.
2. **Data minimization:** Exact coordinates are never exposed publicly; student PII is redacted after 12 months (`pii_retention`); OTPs are purged after 1 hour; expired sessions/reset tokens are purged by `session_token_cleanup`.
3. **Edge TLS:** Enable TLS 1.3 + hybrid post-quantum key agreement (`X25519MLKEM768`) at the CDN/edge (Cloudflare Universal SSL supports this automatically for modern Chrome/Firefox/Edge clients).

---

## 4. Key Management, Rotation & Interoperability Plan
- **Generation:** Strictly CSPRNG via Node.js built-in OpenSSL (`crypto.randomBytes`, `crypto.generateKeyPairSync`).
- **Rotation:** `DOC_ENCRYPTION_KEYRING="v2:<64hex>,v1:<64hex>"` + `DOC_ENCRYPTION_ACTIVE_KID=v2` enables zero-downtime key rotation while decrypting `v1`/`GKE1` blobs seamlessly.
- **Revocation / Destruction:** Revoking `JWT_SECRET` invalidates all sessions; rotating backup KEM keys requires generating a new `backup-kem-*.json` pair and securely deleting retired private keys after retention expiry (30 days daily / 12+ months compliance archives).
- **Client Interoperability:** Browser clients require zero custom JS PQC libraries; standard TLS 1.3 browsers negotiate `X25519MLKEM768` transparently when supported by the edge and gracefully fall back to `X25519` for legacy browsers.
- **Migration Phases:**
  1. **Phase 1 (Complete):** Crypto-agility module (`crypto-agility.ts`), `GKE2` keyring, `GKB2`/`GKPQ` backup CLI, `Ed25519+ML-DSA-65` & `SLH-DSA` signing, `scrypt N=32768` + opt-in `Argon2id`.
  2. **Phase 2 (Operator / External):** Upgrade Hostinger & CI Node.js runtime to 24 LTS / 26+; enable `HASH_SECRET`, `DOC_ENCRYPTION_KEYRING`, `BACKUP_PQC_PUBLIC_KEY_FILE`, and Cloudflare hybrid TLS 1.3.
  3. **Phase 3 (Long-Term):** Adopt PQC-enabled MySQL/S3/KMS endpoints and automated key rotation when cloud providers ship FIPS 203/204/205 support.
