# Authentication & Authorization Security Audit

**Date:** 25 December 2026  
**Scope:** Full repository (`src/proxy.ts`, `src/lib/server/auth.ts`, `src/lib/server/auth-crypto.ts`, `src/app/auth/page.tsx`, all `/api/v1/**` route handlers, role portals, cookies, CSRF, OTP, rate limiting, and session handling).

---

## 1. Executive Security Summary

Two repository-wide authentication and authorization audit passes were completed and remediated directly in source code. Every critical and high-severity issue identified in code was fixed, verified with automated unit, coverage, build, and live HTTP checks against the compiled Next.js 16 production server.

No known critical or high auth/IDOR vulnerabilities remain unresolved in the audited source files. However, live multi-user MySQL session/IDOR tests could not be run locally because no MySQL/MariaDB server or running Docker daemon is available in this environment (see Section 9 for remaining risks and manual verification steps).

---

## 2. Authentication Architecture

- **Method:** Mobile OTP-first (`otp_verifications`, salted SHA-256 hash via `hashOtp()`, 5-minute TTL, max 3 verification attempts, `5 req/hr/mobile` SQL limit + `20 req/hr/IP` request limiter + `30 req/15m/IP` verify limiter). Optional Hostinger SMTP email delivery.
- **Purpose allowlist:** `otp/request` accepts `REGISTRATION`, `LOGIN`, `LEAD_SUBMIT`, and `PARENTAL_CONSENT`. `otp/verify` accepts only `LOGIN`, `REGISTRATION`, and `LEAD_SUBMIT` (`PARENTAL_CONSENT` can only be consumed inside a minor's `LEAD_SUBMIT` flow).
- **Minor consent:** Mandatory separate guardian mobile (`cleanGuardianMobile !== mobile`) and `PARENTAL_CONSENT` OTP verified against `otp_verifications` when `declared_age < 18`.
- **Session:** HS256 JWT stored in an `HttpOnly; SameSite=Lax` cookie (`gk_jwt`, `Secure` in production), backed by a SHA-256 token hash in MySQL `sessions` for server-side revocation on logout. Logout clears the cookie with matching `HttpOnly; SameSite=Lax; Secure` attributes.
- **Constant-time verification:** JWT signature, student/guardian OTP hashes, `CRON_SECRET` Bearer comparison, and lead `contact_mobile` hash checks all use `crypto.timingSafeEqual` via `safeEqual()`.
- **Fail-closed production guards:**
  - `JWT_SECRET` throws in `NODE_ENV=production` if missing or starts with `CHANGE_ME`.
  - `isDemoModeAllowed()` requires both `NODE_ENV !== "production"` and `NEXT_PUBLIC_USE_MOCK_FALLBACK !== "false"`.
  - `getAuthUser()` never bypasses MySQL session revocation checks in production.
  - All authenticated GET and mutating endpoints return `503 SERVICE_UNAVAILABLE` when MySQL is unavailable in production instead of demo/empty data or synthetic `200`/`201` responses.

---

## 3. Authorization Architecture

- **Page-level (`src/proxy.ts`):** Verifies HS256 JWT signature, algorithm, claims, and expiry in a fail-closed `try/catch`, clears invalid cookies, and enforces role-to-portal mapping:
  - `/admin/verification`, `/admin/feedback` → `MAIN_ADMIN`, `STAFF`
  - `/admin/**` → `MAIN_ADMIN`
  - `/staff/**` → `STAFF`, `MAIN_ADMIN`
  - `/agency/**` → `AGENCY_ADMIN`, `MAIN_ADMIN`
  - `/tutor/**` → `TUTOR`, `MAIN_ADMIN`
  - `/student/**` → `STUDENT`, `MAIN_ADMIN`
  - Public routes (`/`, `/search`, `/tutors/[id]`, `/auth`, legal pages, `/robots.txt`, `/sitemap.xml`) remain accessible anonymously.
- **API-level (`requireAuth`):** Enforces valid HS256 JWT signature/expiry, live unrevoked MySQL `sessions` row, active non-deleted `users.account_status` (rejects `SUSPENDED`/`DELETED`), and allowed role list.
- **Row-level ownership:** Enforced in SQL for student/tutor/agency lead reads, cancellations, status updates, staff document redaction locks (`redaction_locked_by`), and authenticated lead submission (`contact_mobile` bound to `authUser.mobile_hash` for non-admin roles).
- **CSRF protection:** `isSameOriginRequest(req)` rejects cross-origin browser requests (`Origin` host mismatch) with `403 FORBIDDEN` across state-changing endpoints.

---

## 4. Vulnerabilities Discovered & Fixed

| Severity | Vulnerability | Location | Root Cause & Fix |
|---|---|---|---|
| **Critical** | Forged cookie bypass & missing role check on portal pages | `src/proxy.ts` *(first pass)* | Previously checked cookie presence only. Now verifies HS256 JWT signature + expiry via `verifyJwt()`, clears invalid cookies on failure, and enforces role-to-prefix RBAC. |
| **High** | IDOR on `GET /api/v1/leads/[id]` and `DELETE /api/v1/leads/[id]` | `src/app/api/v1/leads/[id]/route.ts` | Missing ownership check allowed any authenticated user to read or cancel another user's lead. Enforced `student_user_id`, `tutor_user_id`, `agency_user_id` (or `MAIN_ADMIN`) and `503` fail-closed when DB is unavailable. |
| **High** | IDOR on `PATCH /api/v1/leads/[id]/status` | `src/app/api/v1/leads/[id]/status/route.ts` *(first pass)* | Restricted status updates to owning tutor/agency or `MAIN_ADMIN`. |
| **High** | Unauthenticated lead submission & mobile spoofing | `src/app/api/v1/leads/route.ts` | Live `POST /api/v1/leads` now requires an OTP-verified session JWT when MySQL is configured, persists `sr.user_id = authUser.sub`, rejects spoofed `contact_mobile` (`!safeEqual(sha256Hex(cleanMobile), authUser.mobile_hash)` for non-admins), and fails closed (`503`) in production via `isDemoModeAllowed()`. |
| **High** | Production `!pool` fake success / demo data leakage | All protected API routes, `privacy/[type]`, `leads` | Previously returned `200`/`201`, empty arrays, or demo payloads when MySQL was absent. Added `!isDemoModeAllowed()` `503 SERVICE_UNAVAILABLE` guards across all protected GET/POST/PUT/PATCH/DELETE routes and `POST /api/v1/privacy/[type]`. |
| **High** | `PARENTAL_CONSENT` OTP usable directly in `otp/verify` | `src/app/api/v1/auth/otp/verify/route.ts` | Added `ALLOWED_VERIFY_PURPOSES` (`LOGIN`, `REGISTRATION`, `LEAD_SUBMIT`) so `PARENTAL_CONSENT` cannot mint a `STUDENT` login session directly. Also blocked minor guardian mobile equal to student mobile and rejected `ACCOUNT_DELETED` (`403`). |
| **Medium** | JWT claim/algorithm hardening & non-constant-time secret/OTP comparisons | `src/lib/server/auth.ts`, `src/lib/server/auth-crypto.ts`, `cron/run`, `otp/verify` | Validated `header.alg === "HS256"`, non-empty string `sub`/`jti`, `VALID_ROLES` membership, and numeric `exp`. Switched JWT sig, OTP hashes, and `CRON_SECRET` checks to `safeEqual()` (`crypto.timingSafeEqual`). |
| **Medium** | Missing CSRF `Origin` checks on state-changing routes | `auth/otp/*`, `complaints`, `privacy/[type]`, `staff/documents/[id]`, `tutor/*`, `agency/*`, `admin/*`, `lead-assignments/*`, `leads/*`, `notifications`, `students/profile` | Added `isSameOriginRequest(req)` returning `403` on cross-origin `Origin` headers. |
| **Medium** | Missing redaction lock ownership check | `src/app/api/v1/staff/documents/[id]/route.ts` | Enforced `redaction_locked_by IS NULL OR redaction_locked_by = ? OR isAdmin` on `lock`, `approve`, and `reject`, returning `409 CONFLICT` on lock contention. |
| **Medium** | Missing enum/MIME/size checks on document upload, verify decision, feedback status, and complaint targets | `tutor/documents/route.ts`, `admin/tutors/[id]/verify/route.ts`, `admin/feedback/route.ts`, `complaints/route.ts` | Added `ALLOWED_DOC_TYPES`, `ALLOWED_MIME_TYPES`, 5 MB / 10 MB size caps, `VALID_DECISIONS`, `VALID_STATUSES`, target tutor existence (`404`), and self-complaint check (`400`). |
| **Medium** | Open redirect risk on post-login `?next=` & unthrottled OTP verify / privacy endpoints | `src/app/auth/page.tsx`, `otp/verify/route.ts`, `privacy/[type]/route.ts` | Added `sanitizeRedirectPath()` rejecting `//`, `\`, and external URLs. Added IP rate limits (`30/15m` on `otp/verify`, `10/1h` on `privacy/[type]`) and `details` length validation (`<= 2000`). |
| **Low** | Logout cookie flag mismatch | `src/app/api/v1/auth/logout/route.ts` | Matched `sameSite: "lax"` and `secure: process.env.NODE_ENV === "production"` when clearing `gk_jwt`. |
| **Previously Fixed** | Production demo OTP bypass, unverified minor guardian OTP, `localStorage` JWT XSS risk, default `MAIN_ADMIN` UI role | `auth.ts`, `otp/verify`, `auth/page.tsx`, `role-context.tsx`, `AppShell.tsx` *(first pass)* | Closed and covered by regression tests. |

---

## 5. Files & Modules Modified (Second Audit Pass)

- **New shared module:**
  - `src/lib/server/auth-crypto.ts` (zero-dependency pure helpers: `VALID_ROLES`, `b64urlEncode`, `b64urlDecode`, `sha256Hex`, `hashOtp`, `generateOtpCode`, `generateSalt`, `safeEqual`, `sanitizeRedirectPath`).
- **Core auth & UI:**
  - `src/lib/server/auth.ts`
  - `src/app/auth/page.tsx`
- **API routes hardened:**
  - `src/app/api/v1/auth/otp/request/route.ts`
  - `src/app/api/v1/auth/otp/verify/route.ts`
  - `src/app/api/v1/auth/logout/route.ts`
  - `src/app/api/v1/auth/session/route.ts`
  - `src/app/api/v1/cron/run/route.ts`
  - `src/app/api/v1/complaints/route.ts`
  - `src/app/api/v1/notifications/route.ts`
  - `src/app/api/v1/privacy/[type]/route.ts`
  - `src/app/api/v1/leads/route.ts`
  - `src/app/api/v1/leads/[id]/route.ts`
  - `src/app/api/v1/lead-assignments/[id]/accept/route.ts`
  - `src/app/api/v1/lead-assignments/[id]/reject/route.ts`
  - `src/app/api/v1/students/profile/route.ts`
  - `src/app/api/v1/agency/leads/route.ts`
  - `src/app/api/v1/agency/setup/complete/route.ts`
  - `src/app/api/v1/agency/tutors/route.ts`
  - `src/app/api/v1/staff/documents/[id]/route.ts`
  - `src/app/api/v1/staff/redaction-queue/route.ts`
  - `src/app/api/v1/tutor/availability/route.ts`
  - `src/app/api/v1/tutor/busy-slots/route.ts`
  - `src/app/api/v1/tutor/documents/route.ts`
  - `src/app/api/v1/tutor/leads/route.ts`
  - `src/app/api/v1/tutor/profile/route.ts`
  - `src/app/api/v1/tutor/subjects/request/route.ts`
  - `src/app/api/v1/tutor/submit-for-verification/route.ts`
  - `src/app/api/v1/tutor/update-request/route.ts`
  - `src/app/api/v1/admin/audit-logs/route.ts`
  - `src/app/api/v1/admin/blacklist/route.ts`
  - `src/app/api/v1/admin/feedback/route.ts`
  - `src/app/api/v1/admin/governance/route.ts`
  - `src/app/api/v1/admin/kpi/route.ts`
  - `src/app/api/v1/admin/leads/route.ts`
  - `src/app/api/v1/admin/settings/route.ts`
  - `src/app/api/v1/admin/tutors/[id]/verify/route.ts`
  - `src/app/api/v1/admin/verification-queue/route.ts`
- **Tests:**
  - `scripts/real-modules.test.mts`
  - `scripts/smoke-test.mjs`

*(First-pass files `src/proxy.ts`, `src/lib/role-context.tsx`, `src/components/AppShell.tsx`, and `src/app/api/v1/leads/[id]/status/route.ts` remain in place.)*

---

## 6. Database Changes & Migrations

No schema changes or new migrations were required for this audit pass. All existing deploy-time migrations validate cleanly via `npm run db:migrate:dry`:
- `001_initial_schema.sql` (47 statements, `sha256:bcf0d13647e2`)
- `003_settings_feedback.sql` (5 statements, `sha256:fec0e5364e51`)
- `004_performance_indexes.sql` (8 statements, `sha256:4e0868605253`)

---

## 7. Automated Tests Added

- **`scripts/real-modules.test.mts`:** Directly imports and tests `src/lib/server/auth-crypto.ts` (`safeEqual`, `sanitizeRedirectPath`, `hashOtp`, `generateOtpCode`, `b64urlEncode`, `b64urlDecode`, `sha256Hex`, `VALID_ROLES`) alongside `types.ts`, `cache.ts`, and `rate-limit.ts`.
- **`scripts/smoke-test.mjs`:**
  - Unauthenticated `401` checks expanded to include `GET /api/v1/leads/some-lead-id`.
  - Cross-origin `403` CSRF checks expanded to include `POST /api/v1/auth/otp/request`, `POST /api/v1/auth/otp/verify`, `DELETE /api/v1/leads/some-lead-id`, `PATCH /api/v1/leads/some-lead-id/status`, `POST /api/v1/complaints`, and `POST /api/v1/privacy/grievances`.
  - Added `GET /admin` rejection of forged `alg: "none"` JWT cookie (`-> /auth`).
  - Added strict `GET /admin` RBAC test with a signed `STUDENT` JWT (`SMOKE_JWT_SECRET` required — fails if omitted, redirects `-> /?error=forbidden`).

---

## 8. Test Execution Results (25 December 2026)

- **`npm run quality-gate`:** **PASSED** (exit `0`)
  - `npm audit --audit-level=high`: `found 0 vulnerabilities`
  - `npm run typecheck` (`tsc --noEmit`): `0` errors
  - `npm run lint` (`tsc --noEmit`): `0` errors
  - `npm run test:unit`: `17/17` passed (`0` failed)
  - `npm run db:migrate:dry`: `3` migrations parsed (`47 + 5 + 8` statements)
  - `npm run build` (Next.js `16.5.3` Turbopack): `62/62` routes + `ƒ Proxy (Middleware)` compiled cleanly
- **`npm run test:coverage`:** **PASSED** (`17/17`, measured only across the 4 directly imported modules — not full repo coverage)
  - `src/lib/server/auth-crypto.ts`: `96.43%` lines, `100.00%` branches, `87.50%` functions
  - `src/lib/server/cache.ts`: `94.12%` lines, `87.50%` branches, `100.00%` functions
  - `src/lib/server/rate-limit.ts`: `80.77%` lines, `85.71%` branches, `100.00%` functions
  - `src/lib/types.ts`: `100.00%` lines, `100.00%` branches, `100.00%` functions
  - Combined: `97.00%` lines, `94.59%` branches, `92.86%` functions
- **`npm run test:smoke` (production `next start`, `JWT_SECRET` & `SMOKE_JWT_SECRET` set):** **PASSED** (`72/72` checks)
- **Production fail-closed `503` / purpose check (no `MYSQL_HOST`, `next start` on port `3098`):**
  - `POST /api/v1/privacy/grievances` → `503`
  - `POST /api/v1/leads` (valid consent/fields) → `503`
  - `POST /api/v1/auth/otp/request` (valid mobile/purpose) → `503`
  - `POST /api/v1/auth/otp/verify` (`purpose: "PARENTAL_CONSENT"`) → `400`

*(Note: Node `v26.13.0` emitted a non-fatal `[MODULE_TYPELESS_PACKAGE_JSON]` warning on `src/lib/types.ts`, and Next.js disabled `turbopackPluginRuntimeStrategy: 'workerThreads'` locally on Node 26 while preserving it for Hostinger Node 20.)*

---

## 9. Remaining Risks & Recommendations

- **Live MySQL integration testing (not run locally):** No local MySQL/MariaDB server or running Docker daemon was available. Run the GitHub Actions `mysql-integration` job against real `mysql:8.0` to verify live multi-user IDOR blocking, `sessions` revocation on logout, OTP `FOR UPDATE` locking, minor `PARENTAL_CONSENT` consumption, and `redaction_locked_by` conflict handling.
- **Granular `staff_permissions` enforcement:** `/api/v1/auth/session` returns `staff_permissions` module keys, and `requireAuth` checks role-level access (`STAFF` vs `MAIN_ADMIN`). If multiple staff members are later restricted to specific modules (e.g., redaction only vs feedback), enforce `staff_permissions.module_key` checks inside those API routes.
- **OTP verify JSON response token:** `POST /api/v1/auth/otp/verify` sets the `HttpOnly` `gk_jwt` cookie and also returns `token` in the JSON body for API/client compatibility. If only browser clients are used, omitting `token` from the response body further reduces token exposure.
- **Rate limiter scope:** The in-memory IP rate limiter protects a single Hostinger Node.js process; migrate to a shared store (e.g., Redis) if scaling horizontally across multiple instances.
- **Lead status transitions:** `PATCH /api/v1/leads/[id]/status` enforces ownership and allowlisted target values (`DEMO_SCHEDULED`, `CONVERTED`, `CLOSED`), but does not restrict backward transitions (e.g., `CONVERTED` → `DEMO_SCHEDULED`) or require `ACCEPTED` first. Tighten if strict forward-only transitions are required by operations.
- **JWT key rotation:** Adding a `kid` header claim and multi-secret verification array would allow zero-downtime `JWT_SECRET` rotation in future.
- **Deployment reminder:** The live site at `https://gurukhojo.com` reflects previously deployed code until these local uncommitted changes are committed, pushed to `main`, and rebuilt on Hostinger with `NEXT_PUBLIC_USE_MOCK_FALLBACK=false` and a strong `JWT_SECRET`.
