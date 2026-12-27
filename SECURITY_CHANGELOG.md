# GuruKhojo — Security Changelog

All notable security hardening changes, vulnerability fixes, and cryptographic upgrades are recorded here.

## [2026-12-27] — Full Security Hardening, Crypto Agility & PQC Readiness
### Fixed (High)
- **SEC-H01:** Prevented `otp_hourly_limit` bypass by marking replaced/consumed OTPs `verified = 1, expires_at = NOW(3)` instead of deleting rows inside the 1-hour window (`otp/request`, `otp/verify`, `jobs.ts`).
- **SEC-H02:** Hardened `getClientIp()` against header spoofing (`TRUST_CLOUDFLARE_HEADERS` / `TRUST_PROXY_REAL_IP` opt-in + `net.isIP()` validation) and isolated IP vs account rate-limit pools in `rate-limit.ts`.
- **SEC-H03:** Blocked cross-tutor complaint filing against unrelated tutors in `POST /api/v1/complaints`.
- **SEC-H04 / SEC-H05:** Eliminated plaintext disk staging and silent unencrypted fallbacks in `scripts/backup.sh` (streaming encryption, fail-closed unless `ALLOW_UNENCRYPTED_BACKUP=true`).

### Fixed (Medium & Low)
- Removed raw JWT from `/api/v1/auth/otp/verify` JSON body (HttpOnly cookie only).
- Switched deletion/erasure `audit_logs` identifier prefixes from unkeyed `SHA-256` to keyed `HMAC-SHA256`.
- Added streaming `readBoundedJson()` (`413`) and pre-`formData()` `checkUploadContentLength()` guards.
- Failed closed on omitted/invalid `declared_age` in `POST /api/v1/leads`.
- Scrubbed `?reset_token=` and `?token=` from browser URL/history on `/auth` and `/agency/onboarding`.
- Centralized `isPreviewModeEnabled()` checking `NODE_ENV !== "production"`.
- Added `session_token_cleanup` cron job for stale `sessions`, `password_reset_tokens`, and expired temporary `student_blacklist` rows.
- Unified `buildMysqlSslConfig()` (`true`/`1`/`yes` + `MYSQL_SSL_CA`) + `VERIFY_IDENTITY` in `backup.sh` + `multipleStatements: false`.
- Added `017_security_hardening.sql` (`uq_agency_setup_token_hash`, `trg_prevent_self_complaint_update`).
- Added symlink-escape check in `storage.ts`, atomic `FOR UPDATE` guards in `tutor/submit-for-verification` and `auth/password/set`, `ACTIVE` agency gate on `agency/staff`, `COMPLAINT_MGMT` typo fix, photo/edu upload scoping, `cleanup.mjs` host locking, `persist-credentials: false` across all workflows, scrubbed prod QA artifacts, `.gitignore` key/dump rules, and fail-closed `migrate.mjs --seed`.

### Added (Cryptography, PQC, Supply Chain & CI)
- `src/lib/server/crypto-agility.ts`: `GKE2` keyring AEAD (`AES-256-GCM` / `ChaCha20-Poly1305` + AAD), hybrid `GKPQ` (`X25519 + ML-KEM-768`, FIPS 203), hybrid signatures (`Ed25519 + ML-DSA-65`, FIPS 204), and `SLH-DSA-SHA2-128s` (FIPS 205).
- `src/lib/server/password.ts`: upgraded default `scrypt` `N=16384`→`32768` + opt-in native `Argon2id` + progressive login rehash.
- `scripts/crypto-backup.mjs`, `scripts/generate-sbom.mjs`, `SBOM.json` (CycloneDX 1.5, 133 components), `scripts/crypto-pqc-security.test.mts`.
- `.github/workflows/security.yml` (npm audit moderate+, SBOM check, crypto probe, Gitleaks, Semgrep, Trivy, OSV-Scanner, actionlint) and `.github/dependabot.yml`.
- Security deliverables: `SECURITY_AUDIT.md`, `SECURITY_REMEDIATION.md`, `QUANTUM_READINESS.md`, `CRYPTOGRAPHY_INVENTORY.md`, `THREAT_MODEL.md`, `INCIDENT_RESPONSE.md`, `SECURITY_TESTING.md`, `SBOM.json`, `SECURITY_CHANGELOG.md`.

## [2026-12-26] — Dependency Vulnerability Patch
- Upgraded `nodemailer` from `11.1.0` → **`11.4.0`** resolving `GHSA-7pv9-32cg-2c45` (High), `GHSA-hx48-g5f7-gf47` (Moderate), and `GHSA-6jq5-7362-344c` (Moderate); added `requireTLS`, `disableFileAccess: true`, and `disableUrlAccess: true` to both SMTP transporters.
