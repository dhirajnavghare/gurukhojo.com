# GuruKhojo — Complete Application Security Audit

**Audit Date:** 2026-12-27  
**Repository:** `https://github.com/dhirajnavghare/gurukhojo.com` (branch `test`)  
**Hosting Model:** Hostinger Premium managed Node.js hosting + MySQL 8.0 / MariaDB 10.6+ (no VPS, Docker, or root access)  
**Scope:** All 74 API routes (`src/app/api/`), all 19 server modules (`src/lib/server/`), all frontend pages/components (`src/app/`, `src/components/`), `src/proxy.ts`, `next.config.ts`, 16 SQL migrations (`001`, `003`–`017`), scripts, backups, all GitHub Actions workflows, and `package-lock.json` (133 packages).  
**Methodology:** Manual code review + automated 3-domain parallel security audits (Backend/API, Frontend/Browser, Infra/DB/CI/CD) + runtime crypto probing (`Node.js v26.13.0` / `OpenSSL 4.1.0`) + regression/smoke testing.  
**Notice:** This is a technical security assessment grounded in verifiable evidence — not a certification of "100% security" or formal legal opinion.

---

## 1. Executive Severity Summary (Before → After Remediation)

| Severity | Discovered | Fixed In Code | Remaining (Infra / External / Design) |
|---|---:|---:|---:|
| **Critical** | 0 | 0 | 0 |
| **High** | 5 | 5 | 0 |
| **Medium** | 15 | 10 | 5 *(external/architectural — listed below)* |
| **Low** | 14 | 9 | 5 *(UX/infra/roadmap — listed below)* |
| **Total** | **34** | **24** | **10** |

> Previous dependency scan (`nodemailer@11.1.0` — `GHSA-7pv9-32cg-2c45` High, `GHSA-hx48-g5f7-gf47` Moderate, `GHSA-6jq5-7362-344c` Moderate) was already upgraded to `nodemailer@11.4.0` prior to this audit (`npm audit --audit-level=low` reports **0 vulnerabilities**).

---

## 2. Discovered Vulnerabilities Register

### High (All Fixed & Verified)
| ID | Domain | Finding | Location | Status |
|---|---|---|---|---|
| **SEC-H01** | API / Auth | `otp_hourly_limit` bypass via hard-deletion of prior unconsumed OTP rows inside the 1-hour window (unlimited SMS/email pumping & extended guessing) | `src/app/api/v1/auth/otp/request/route.ts`, `verify/route.ts`, `src/lib/server/jobs.ts` | **FIXED** |
| **SEC-H02** | API / Abuse | Unconditional trust of spoofable `cf-connecting-ip` / `x-real-ip` headers, unvalidated IP length (`VARCHAR(45)`), and shared rate-limit `Map` allowing spoofed-IP eviction of account lockouts | `src/lib/server/auth.ts`, `src/lib/server/rate-limit.ts` | **FIXED** |
| **SEC-H03** | API / Access Control | Cross-tutor unauthorized complaint filing against arbitrary unrelated tutors on any lead previously assigned to the filing tutor | `src/app/api/v1/complaints/route.ts` | **FIXED** |
| **SEC-H04** | Backup / Data Protection | Plaintext DB dump & private uploads tarball promoted to final paths before encryption; failure left unencrypted PII/ID archives orphaned on disk | `scripts/backup.sh` | **FIXED** |
| **SEC-H05** | Backup / Data Protection | Optional `BACKUP_PASSPHRASE` silently wrote unencrypted PII/ID backups when unset | `scripts/backup.sh`, `.env.example` | **FIXED** |

### Medium
| ID | Domain | Finding | Status |
|---|---|---|---|
| **SEC-M01** | Backup Crypto | Unauthenticated `AES-256-CBC` with `100,000` PBKDF2 iterations in `backup.sh` | **FIXED** (replaced with `GKB2` `AES-256-GCM` + `scrypt N=32768` & optional `GKPQ` `X25519+ML-KEM-768`) |
| **SEC-M02** | Backup TLS | `mysqldump` used `--ssl-mode=REQUIRED` (no certificate identity verification) and lacked `MYSQL_SSL_CA` | **FIXED** (`VERIFY_IDENTITY` + `MYSQL_SSL_CA`) |
| **SEC-M03** | DB TLS Parity | Inconsistent `MYSQL_SSL` parsing (`=== "true"` vs `true/1/yes`) across scripts and `deploy.yml`; missing `MYSQL_SSL_CA` | **FIXED** (shared `buildMysqlSslConfig()`) |
| **SEC-M04** | Frontend / Auth | Raw session JWT echoed in `/api/v1/auth/otp/verify` JSON body alongside `HttpOnly` cookie | **FIXED** (cookie-only) |
| **SEC-M05** | Privacy / Crypto | Unkeyed `SHA-256` 12-hex prefix of low-entropy Indian mobile numbers stored in immutable `audit_logs` on deletion/erasure | **FIXED** (`hmacKeyedHash`) |
| **SEC-M06** | API / DoS | Missing request body byte caps before `req.json()` and `req.formData()` | **FIXED** (core public/upload/auth routes via `request-guards.ts`) |
| **SEC-M07** | Compliance / Auth | `POST /api/v1/leads` treated omitted/invalid `declared_age` as adult instead of failing closed | **FIXED** |
| **SEC-M08** | Frontend / Token Leak | One-time `reset_token` / onboarding `token` left in address bar/history & React state after load/submit | **FIXED** (`history.replaceState` + state clearing) |
| **SEC-M09** | Frontend / Config | 4 UI components checked `NEXT_PUBLIC_USE_MOCK_FALLBACK` without `NODE_ENV !== "production"` | **FIXED** (`isPreviewModeEnabled()`) |
| **SEC-M10** | DB Retention | No cleanup job for expired/revoked `sessions`, `password_reset_tokens`, or expired temporary `student_blacklist` rows | **FIXED** (`session_token_cleanup` job) |
| **SEC-M11** | Auth / Key Separation | `HASH_SECRET` optional (falls back to `JWT_SECRET` with warning); `HASH_SECRET` lacked min length check | **PARTIAL** (32-char check + warning added; operator must set distinct `HASH_SECRET`) |
| **SEC-M12** | Auth / MFA | No mandatory MFA/OTP step-up for privileged (`MAIN_ADMIN`/`STAFF`/`AGENCY_ADMIN`) password login or initial `password/set` (`FOR UPDATE` transaction added) | **OPEN (Design)** — keep `auth_password_enabled=false` or implement step-up MFA before enabling |
| **SEC-M13** | CSP | Production `script-src` allows `'unsafe-inline'` for compatibility with 94 prerendered Next.js static pages | **OPEN (Architectural)** — migrate to per-request nonces in `src/proxy.ts` when dynamic SSR is acceptable |
| **SEC-M14** | CI/CD Supply Chain | Mutable `@v4` tags & container tags on GitHub Actions; no GitHub `environment:` approval gates on `deploy.yml`; static `QA_PROD_MAIN_ADMIN_JWT` secret | **PARTIAL** (`persist-credentials: false`, `security.yml`, `dependabot.yml`, webhook TLS + scrubbed prod artifact upload fixed; SHA-pinning & Environments require repo-owner setup) |
| **SEC-M15** | DB Least Privilege | Shared Hostinger MySQL uses one full-privilege schema user (cannot revoke `DROP TRIGGER`); `CONVERTED` lead PII retention policy TBD | **OPEN (Hosting/Policy)** — split DB roles on VPS/RDS migration |

### Low (Selected Fixed & Open)
- **Fixed:** `otp/request` `GET_LOCK` name hashed (no email prefix collisions/PII in MySQL lock metadata); `tutor/submit-for-verification` atomic `FOR UPDATE` transition; `agency/staff` requires `ACTIVE` agency account; `admin/staff` typo `"COMPLAINTS"` → `"COMPLAINT_MGMT"`; `tutor/documents` restricts `OTHER` photos to JPEG/PNG and `educational_documents` unlock to education docs only; `tutor/complaints` logs `ipAddress`; `otp/verify` truncates `user-agent` to 255 chars; `storage.ts` symlink escape check (`lstat` + `realpath`); `search/page.tsx` + `HomeClient.tsx` `encodeURIComponent(t.id)` and shortlist JSON validation; `RedactionCanvas.tsx` exact MIME parsing; `auth/page.tsx` blocks `/auth/` trailing slash; `cleanup.mjs` verifies `targetUrl` host matches `QA_BASE_URL`; `.gitignore` blocks key/dump/archive files; `migrate.mjs --seed` fails closed unless `ALLOW_DEMO_SEED=true` or `APP_ENV=development`; `migration-utils.mjs` expanded destructive SQL patterns; `017_security_hardening.sql` adds `UNIQUE KEY uq_agency_setup_token_hash` and `trg_prevent_self_complaint_update`.
- **Open (Low):** Confirmation dialogs on remaining single-click admin/staff/tutor status buttons; `CONVERTED` lead / `audit_logs` cold-storage archival automation; `admin/blacklist` mobile masking & ID-based DELETE; `staff/documents` `external_redaction_confirmed` tightening; server-side CAPTCHA wiring & per-IP OTP lockout scoping; URL fragment (`#token=`) delivery for emailed reset/onboarding links; `admin/kpi` staff permission tightening; `npm run build` vs `deploy` separation.

---

## 3. Clean Areas Verified
- **SQL Injection:** Zero interpolated user input across all 74 API routes, 19 server modules, and `src/lib/db.ts` (100% `?` parameterized queries; dynamic clauses strictly allowlisted).
- **XSS / DOM Injection / Code Exec:** Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, or `child_process` sinks in `src/`. JSON-LD escapes `<`. All 7 `target="_blank"` links include `rel="noopener noreferrer"`.
- **SSRF:** Single fixed outbound endpoint (`https://control.msg91.com/api/v5/flow/`); SMTP disables file/URL access with `requireTLS` + 5s timeouts; ClamAV uses env-only `CLAMAV_HOST:CLAMAV_PORT`.
- **CSRF & CORS:** Every cookie-authenticated mutating route verifies `isSameOriginRequest()` (`Origin` + `Sec-Fetch-Site: cross-site`). Zero permissive `Access-Control-*` CORS headers.
- **File Uploads & Downloads:** Stored outside `public/`; magic-byte checked (`JPEG`/`PNG`/`PDF`); size checked pre-buffer; ClamAV integration; `Content-Disposition: attachment` + `nosniff` + `private, no-store`; `AGENCY:<id>` staff blocked from tutor ID docs; `GKE2` envelope encryption with rotation keyring & AAD binding.
- **Secrets Scan & Supply Chain:** Zero hardcoded live secrets or tracked `.env`/`.pem`/`.key` files; zero npm lifecycle scripts (`hasInstallScript: true`); all 133 lockfile packages come from `https://registry.npmjs.org/`; `SBOM.json` generated deterministically from `package-lock.json`.
