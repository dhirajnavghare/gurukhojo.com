# GuruKhojo — Security Audit Report

**Audit Date:** 2026-12-25  
**Scope:** Full repository (`src/`, `scripts/`, `database/mysql/`, `.github/`, `next.config.ts`)  
**Standards:** OWASP Top 10 (2021), OWASP API Security Top 10 (2023), Blueprint v30 §16/§19/§20

---

## 1. Authentication Assessment

| Control | Implementation | Status |
|---|---|---|
| Password Hashing | Node built-in `crypto.scrypt` (`N=16384, r=8, p=1`, random salt, `timingSafeEqual`) in `src/lib/server/password.ts` | PASS (unit + code verified) |
| Password Policy & Reset | Min policy check; CSPRNG SHA-256 reset tokens, 30m TTL, single-use (`used_at`), revokes **all** active sessions on reset | PASS (code verified; live MySQL/SMTP **NOT VERIFIED**) |
| OTP Storage (§16.8) | Keyed HMAC-SHA256 (`"${otp}||${salt}"`, random 16-byte salt); raw OTP never stored; hard-deleted on verify or delivery failure; `otp_cleanup` purges expired rows | PASS (unit + code verified) |
| OTP Expiry & Attempts (§16.7) | Default 300s TTL checked strictly inside MySQL (`<= NOW(3)`, pool timezone `"Z"`); 3rd failure immediately sets `expires_at = NOW(3)` + returns `400 OTP_MAX_ATTEMPTS_REACHED` | PASS (code verified) |
| Account Enumeration | `password/forgot` returns generic `200` on unknown email, suspended accounts, and per-account rate-limit hits; `password/login` always runs `verifyPassword` even for unknown emails | PASS *(minor `503` SMTP-failure oracle noted in `KNOWN_ISSUES.md`)* |
| Sessions & Logout | HS256 JWT in `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookie `gk_jwt`; DB-backed `sessions` table checked for `revoked_at IS NULL` + `users.role === claims.role`; logout revokes DB hash and clears cookie | PASS (unit + smoke verified; DB revocation **NOT VERIFIED** live) |
| Brute-Force / Rate Limiting | Bounded in-process rate limiter (`src/lib/server/rate-limit.ts`) on OTP IP/destination (`5/hr`), leads (`3/hr`), profile updates (`10/hr`), password login/forgot/reset, privacy requests, search/detail (`120/min/IP`), plus `abuse_flags` streak blocking across **both** SMS and Email | PASS (per-worker; multi-worker edge limits need Cloudflare) |
| MFA (2FA) | Optional flag not yet implemented | NOT IMPLEMENTED *(low/medium risk — noted in `KNOWN_ISSUES.md`)* |

---

## 2. Authorization & Role-Based Access Control Matrix

Every protected page passes through `src/proxy.ts`; every protected API route checks JWT + live DB session + server-side role/permission/ownership (never trusting browser-supplied role or user IDs).

| Endpoint Group | Allowed Roles | Additional Server Checks | Cross-Role / IDOR Protection |
|---|---|---|---|
| `/api/health`, `/api/v1/ready`, `/api/v1/capabilities` | Public | Zero secrets emitted | Verified by smoke test |
| `/api/v1/search/{data,tutors,tutors/[id],nearest-area}` | Public (unless `guest_browsing=false`) | Rate limit `120/min/IP`; never returns `lat`/`lng`, phone, email, or unverified tutors | Verified |
| `POST /api/v1/leads` | Authenticated (`STUDENT`, `MAIN_ADMIN`, etc.) | **JWT checked FIRST (`401`)** before body/feature checks; `hmacKeyedHash(contact) === claims.mobile_hash`; blacklist; `3/hr` limit | Verified |
| `GET/DELETE /api/v1/leads/[id]` | Owner / `MAIN_ADMIN` | Row-level owner check (`student_user_id`, `tutor_user_id`, `agency_user_id`) | Prevents IDOR |
| `GET /api/v1/tutor/leads` | `TUTOR` | Student `contact_name`/`mobile`/`email` returned strictly `IF(la.status = 'ACCEPTED', ..., NULL)` | Verified |
| `POST /api/v1/lead-assignments/[id]/{accept,reject}` | Owning `TUTOR` | Ownership check + atomic `status = 'ASSIGNED'` + SQL expiry check | Verified |
| `GET/POST /api/v1/tutor/documents` | `TUTOR` | `multipart/form-data` bytes required; size checked pre-buffer (`5 MB` ID / `10 MB` edu); magic bytes; ClamAV; max 10 docs | Verified |
| `GET /api/v1/tutor/documents/[id]/download` | Owning `TUTOR`, `MAIN_ADMIN`, non-agency `DOC_VERIFICATION` `STAFF` | **Blocks `AGENCY:<id>` staff (`403`)**; 5-min HMAC signed URL option (`safeEqual` + DB re-check); logs `DOC_ACCESSED` | Verified |
| `/api/v1/staff/redaction-queue`, `/api/v1/staff/documents/[id]` | `MAIN_ADMIN`, non-agency `DOC_VERIFICATION` `STAFF` | **Blocks `AGENCY:<id>` staff (`403`)**; 10m lock ownership check | Verified |
| `/api/v1/admin/verification-queue` | `MAIN_ADMIN`, non-agency `DOC_VERIFICATION` `STAFF` | Enforces `DOC_VERIFICATION` + blocks `AGENCY:<id>` staff | Verified |
| `/api/v1/agency/{leads,tutors,staff,complaints}` | `AGENCY_ADMIN`, `AGENCY:<id>` `STAFF` | Strictly scoped by `resolveAgencyScope()`; caps enforced (`staff_limit`, `tutor_limit`) | Tenant-isolated |
| `/api/v1/admin/{agencies,staff,settings,config,blacklist,audit-logs,users/[id],tutors/[id]/verify,tutors/[id]/suspend,complaints/[id]/resolve,privacy-requests/[id]/resolve}` | `MAIN_ADMIN` | CSRF + live role match + immutable `audit_logs` | Verified |
| `/api/v1/admin/{leads,students,tutors,complaints,feedback,update-requests,kpi}` | `MAIN_ADMIN` / module-scoped `STAFF` | `requireStaffPermission()`; `AGENCY:<id>` scoped on `complaints`; PII masked in list responses | Verified |
| `POST /api/v1/cron/run` | System | Constant-time `CRON_SECRET` Bearer check + `VALID_JOBS` allowlist | Verified |

---

## 3. OWASP Top 10 & API Security Top 10 Assessment

- **A01 Broken Access Control / API1 BOLA / API5 BFLA:** Enforced via `proxy.ts`, `requireAuth`, `requireStaffPermission`, `resolveAgencyScope`, `isAgencyScopedStaff`, ownership SQL predicates, and single-accepted unique DB constraint (`012`).
- **A02 Cryptographic Failures:** Keyed HMAC-SHA256 OTP hashes, `scrypt` password hashes, CSPRNG tokens (`crypto.randomBytes` / `crypto.randomInt`), optional AES-256-GCM document encryption at rest (`GKE1`), `HSTS` (`max-age=31536000; includeSubDomains`).
- **A03 Injection (SQLi / XSS / Command Injection):** Zero `${...}` interpolation inside `.query()` calls (100% `?` parameterized); zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function`/`child_process` sinks in `src/`.
- **A04 Insecure Design / Business Logic:** Atomic lead accept, 1km centroid duplicate check, density cap enforcement on registration + area edits, fail-closed undeclared-age parental OTP (§19.3), active 7-day response penalty unaffected by historical `response_rate >= 60`.
- **A05 Security Misconfiguration:** `poweredByHeader: false`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `CSP` (`frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`). Staging auto-emits `noindex` + `Disallow: /`.
- **A06 Vulnerable Components:** `npm audit`: **0 vulnerabilities** (`critical/high/moderate/low/info = 0`).
- **A07 Auth Failures:** Fixed UTC pool skew, immediate OTP invalidation on 3rd failure, email+SMS lockout streak, session revocation on password reset/suspension/deletion.
- **A08 Integrity Failures:** Migration SHA-256 checksum drift guard (`migrate.mjs`), immutable `audit_logs` & `consent_logs` triggers, `lockfile` integrity, zero deserialization sinks.
- **A09 Logging & Monitoring:** Immutable `audit_logs` covers profile, verification, lead, account, admin, complaint, and document access/virus rejection events; SMS/OTP bodies never logged; `/admin` surfaces §15.6 health metrics.
- **A10 SSRF:** `admin/providers/test` accepts only a strict `Set<ProviderKey>` allowlist (zero user-supplied URLs/hosts); `sendSms` hits fixed MSG91 endpoint with 5s timeout.
- **CSRF & Open Redirects:** `isSameOriginRequest()` checks `Origin` + `Sec-Fetch-Site: cross-site` on all mutating cookie endpoints; `sanitizeRedirectPath()` blocks `//`, `\\`, and external URLs.
- **File Uploads & Path Traversal:** `multipart/form-data` enforced; size cap checked **before** `arrayBuffer()`; JPEG/PNG/PDF magic-byte verification; filename sanitization; `resolveContainedPath()` blocks path traversal outside `.private-uploads/`; `photo_s3_key` scoped to `tutors/<tutorId>/`.
- **Secrets Scan:** Zero `AKIA*`, `sk_live`, `AIza`, `ghp_`, `xox*`, or PEM keys in repo; `git ls-files` confirmed zero `.env`/`.pem`/`.key` tracked; `.gitignore` covers `.env*`, `/.private-uploads/`, `/backups/`, `/qa-results/`.

---

## 4. Security Test Evidence

- `npm run test:unit`: **45/45 PASS** (includes `security-audit.test.mts`, `migration-safety.test.mts`, `config-matrix.test.mts`, `real-modules.test.mts`, `unit-test.mjs`).
- `smoke-test.mjs` (`127.0.0.1:3099`, `EXPECT_AUTH_DISABLED=true`, ephemeral `JWT_SECRET`): **113 PASS**, including unauthenticated `401`s, `alg=none` forged JWT rejection, cross-origin `403`s across mutating routes, `Sec-Fetch-Site: cross-site` `403`, `POST /api/v1/leads` JWT-first `401`, and fail-closed `503` on disabled OTP routes. *(4 search endpoints returned expected `503` because no MySQL or mock fallback was active in that local probe.)*
- **NOT VERIFIED locally:** Live MySQL 8.0 authorization/IDOR/race integration tests (`mysql-integration` CI job on PR) and authenticated Playwright cross-role browser tests (`post-deploy-qa.yml`).
