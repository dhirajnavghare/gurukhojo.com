# GuruKhojo — Production Readiness Audit

**Project:** GuruKhojo (`https://gurukhojo.com` | Staging: `https://qa.gurukhojo.com`)  
**Repository:** `https://github.com/dhirajnavghare/gurukhojo.com`  
**Hosting Target:** Hostinger Premium Web Hosting (Node.js 20/22, MySQL 8.0 / MariaDB 10.6+, no VPS/Docker/root)  
**Branch Audited:** `test` (uncommitted working tree prior to PR `test` → `qa` → `main`)  
**Audit Date:** 2026-12-25

---

## 1. Architecture & Complete Repository Inventory

- **Frontend:** Next.js `16.5.3` (App Router, React `19.3.1`, TypeScript `5.7`, Tailwind CSS `4.1`), **28 page routes**, **12 reusable components** under `src/components/`, **0 `dangerouslySetInnerHTML`/`eval`/TS `any` sinks**, **0 tracked `.env`/key/secret files**.
- **Backend API:** **74 route handlers** under `src/app/api/**` covering Health/Readiness, Capabilities, Adaptive OTP & Optional `scrypt` Password Auth, Public Search + Nearest-Area Haversine GPS, Student Leads/Profile, Tutor Onboarding/Documents/Schedule/Leads/Complaints/Flag Abuse, Agency Onboarding/Leads/Tutors/Staff/Complaints, Staff Redaction Queue, Admin KPI/Monitoring/Verification/Leads/Governance/Config/Rollback/Providers/Complaints/Blacklist/Users/Students/Audit, DPDP Privacy Rights, Notifications, MCP, and `CRON_SECRET`-protected Background Jobs.
- **Database:** MySQL / MariaDB with **15 sequential deploy-time migrations** (`001`, `003`–`016`; `002` is demo-only seed inserting cities/areas/subjects + placeholder `MAIN_ADMIN`/`Priya Sharma`, guarded against production execution) totaling **42 tables, 2 views, 9 triggers**, plus one-time reference seed `database/mysql/seeds/reference_data.sql` (`reference_data_v1`, 22 statements, zero fake accounts/tutors) and env-driven initial admin bootstrap (`scripts/bootstrap-admin.mjs`).
- **Route & API Security Gate:** `src/proxy.ts` enforces HS256 JWT signature/expiry + role-to-portal RBAC on `/admin`, `/staff`, `/agency`, `/tutor`, `/student`; API handlers additionally enforce `requireAuth()` / `requireStaffPermission()` / `resolveAgencyScope()`, live DB session revocation, live `users.role === claims.role`, `isSameOriginRequest()` (`Origin` + `Sec-Fetch-Site: cross-site`), parameterized SQL, and security headers in `next.config.ts`.
- **Dependencies:** `lucide-react`, `mysql2`, `next`, `nodemailer`, `react`, `react-dom` (lean footprint; `npm audit --audit-level=high`: **0 vulnerabilities** across all severities).
- **Exclusions:** `node_modules/`, `.next/`, `.git/`, and local runtime artifacts (`.private-uploads/`, `qa-results/`) are excluded from source audit.

```
Browser (27 pages, AppShell + RoleProvider hydrated via /api/v1/auth/session)
   │  HttpOnly, SameSite=Lax, Secure cookie (`gk_jwt`)
   ▼
src/proxy.ts (JWT + role-to-portal RBAC guard)
   ▼
73 Next.js App Router API Handlers
   ├── config-service.ts   -> platform_settings (30s LRU cache + rollback)
   ├── auth.ts / auth-crypto.ts / password.ts -> users, sessions, otp_verifications, password_reset_tokens
   ├── lead-engine.ts / jobs.ts -> leads, lead_assignments (1 ASSIGNED + 1 ACCEPTED), lead_events, tutor_metrics
   ├── governance.ts / integrations.ts / providers.ts -> notifications, notification_deliveries, SMTP/MSG91
   ├── fraud.ts / rate-limit.ts / metrics.ts / cache.ts -> abuse_flags, bounded in-process state
   └── storage.ts -> .private-uploads/ outside public_html (optional AES-256-GCM via DOC_ENCRYPTION_KEY)
```

---

## 2. Findings & Remediations (Cumulative Through This Audit)

| Severity | Area | Root Cause | Fix Applied | File(s) |
|---|---|---|---|---|
| **Critical** | Auth / OTP Expiry | `mysql2` pool used `timezone: "+05:30"` while comparing UTC timestamps, causing fresh OTPs to appear expired | Switched pools/scripts to `timezone: "Z"`; evaluated expiry inside MySQL (`<= NOW(3)`) | `src/lib/db.ts`, `scripts/*.mjs`, `otp/verify`, `password/reset`, `agency/setup/complete` |
| **Critical** | Session Hydration | `RoleProvider` did not call `/api/v1/auth/session`, causing logged-in workspaces to appear signed out | Hydrate `role`, `full_name`/`email`, and notifications from `/api/v1/auth/session` + `/api/v1/notifications` with `signOut()` wiring | `src/lib/role-context.tsx`, `src/components/AppShell.tsx` |
| **Critical** | Document Access Control (§16.1) | Agency-scoped `STAFF` (`AGENCY:<id>`) could access `download`, `redaction-queue`, `staff/documents/[id]`, and `verification-queue` (which only checked `STAFF` role) | Added `isAgencyScopedStaff()` and blocked `AGENCY:<id>` staff (`403`) across all 4 routes; enforced `DOC_VERIFICATION` on `verification-queue` | `src/lib/server/auth.ts`, `tutor/documents/[id]/download`, `staff/redaction-queue`, `staff/documents/[id]`, `admin/verification-queue` |
| **Critical** | Concurrency / Lead Engine (§11.4, §12.4) | Single `ACCEPTED` assignment lacked DB-level unique guard; admin reassign could collide | Added Migration `012` (`accepted_lead_id`, `uq_lead_single_accepted`, updated triggers) + reassign cleanup | `012_one_accepted_assignment.sql`, `admin/leads/[id]/reassign/route.ts` |
| **High** | DPDP Erasure (§18.7) | `admin/privacy-requests/[id]/resolve` cleared `full_name`/`email` but left `mobile`, `password_hash`, `password_updated_at`, `staff_permissions`, and agency linkage intact | Cleared `mobile = NULL`, `password_hash = NULL`, `password_updated_at = NULL`, deleted `staff_permissions`, and handled `AGENCY_ADMIN` teardown | `src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts` |
| **High** | Minor Parental Consent (§19.3) | Omitting or passing non-numeric `declared_age` on `LEAD_SUBMIT` bypassed guardian OTP check | Failed closed: missing, non-finite, or `< 18` `declared_age` requires guardian OTP | `src/app/api/v1/auth/otp/verify/route.ts` |
| **High** | Upload Validation & Virus Scan (§16.1) | JSON metadata bypass skipped real file bytes; skipped ClamAV scans wrote `virus_scan_ok = 1`; failed virus scans did not notify tutor or log audit event | Require `multipart/form-data` bytes when DB configured/non-demo; set `virus_scan_ok = 1` only when ClamAV ran & passed; notify + log `DOC_VIRUS_REJECTED` | `src/app/api/v1/tutor/documents/route.ts` |
| **High** | `photo_s3_key` Tampering | `PUT /api/v1/tutor/profile` accepted arbitrary strings/URLs | Reject keys containing `://`, `..`, `\`, or outside `tutors/<tutorId>/` | `src/app/api/v1/tutor/profile/route.ts` |
| **High** | Signed Download URLs & Audit (§16.1) | Downloads lacked expiring signed URLs and access audit logs | Added `?mode=url` (5-min HMAC-SHA256 bound to `doc_id`+`uid`+`exp`, DB revocation re-check) + `DOC_ACCESSED` audit log | `src/app/api/v1/tutor/documents/[id]/download/route.ts` |
| **High** | PII in List APIs (§16.1) | List routes returned raw `email`/`mobile` | Added `maskEmail`/`maskMobile` in `auth-crypto.ts` and masked `admin/students`, `admin/agencies`, `admin/staff`, `agency/staff` | `src/lib/server/auth-crypto.ts`, list routes |
| **High** | Lead Submit Auth Order (§17.5) | `POST /api/v1/leads` validated feature flag/body/consent before JWT | Validate JWT first (`401 UNAUTHORIZED`) before `req.json()` or feature/consent checks; synced `smoke-test.mjs` and `ci.yml` | `src/app/api/v1/leads/route.ts`, `scripts/smoke-test.mjs`, `.github/workflows/ci.yml` |
| **High** | Password Login Inactivity (§16.3) | `password/login` did not clear `tutor_profiles.is_inactive = 0` or update `tutor_profiles.last_login_at` | Updated `tutor_profiles` on `TUTOR` password login | `src/app/api/v1/auth/password/login/route.ts` |
| **High** | Rate Limits & OTP Lockout (§16.7) | `PUT /api/v1/tutor/profile` had no rate limit; `EMAIL_ONLY` OTP skipped lockout streak; 3rd failed attempt did not immediately set `expires_at = NOW(3)`; rate-limit hits did not log `abuse_flags` | Enforced `10/hr` on profile updates, extended lockout streak to `COALESCE(destination, mobile)` for both SMS & Email, invalidated OTP on 3rd failure, logged `abuse_flags` | `tutor/profile`, `otp/request`, `otp/verify`, `leads`, `fraud.ts` |
| **Medium** | Response Penalty Early Clear (§16.3) | `penalty_reset` cleared active 7-day penalties early when `response_rate >= 60` | Removed `OR response_rate >= 60`; added manual `RESET_PENALTY` action + **Clear Penalty** button | `src/lib/server/jobs.ts`, `admin/tutors/[id]/suspend`, `admin/tutors`, `admin/trust-safety/page.tsx` |
| **Medium** | Metric Formula (§15.5) | `metric_recalculation` counted late responses past 30m and left aged-out tutors stale; KPI lacked city/agency conversion rates | Enforced `TIMESTAMPDIFF <= window*60`, added `aged_out_reset`, added true `open_leads` + City/Agency `conversion_rate` | `src/lib/server/jobs.ts`, `admin/kpi/route.ts`, `admin/page.tsx` |
| **Medium** | Platform Monitoring (§15.6) | No cache hit/miss counters, latency p95, DB ping, assignment speed, delivery rates, or queue depths on `/admin` | Added bounded `metrics.ts`, `cache.ts` hit/miss counters, `/api/v1/ready` + `/api/v1/admin/kpi` `system_health`, and `/admin` card | `metrics.ts`, `cache.ts`, `ready`, `search/tutors`, `otp/request`, `admin/kpi`, `admin/page.tsx` |
| **Medium** | Busy-Slot Query (§17.4) | `lead-engine.ts` filtered `tutor_busy_slots` in JS loop; missing `(tutor_id, day_of_week)` composite index | Added Migration `014` (`idx_tbs_tutor_day`) + SQL `NOT EXISTS` subquery inside Stage 1 query | `014_busy_slots_composite_index.sql`, `src/lib/server/lead-engine.ts` |
| **Medium** | Cron Job Allowlist & Tutor Detail Limit | `cron/run` accepted unknown job strings silently; `search/tutors/[id]` lacked rate limit, `guest_browsing` check, and `Cache-Control` | Added `VALID_JOBS` allowlist (`400`); added `120/min/IP` rate limit, `guest_browsing` guard, and `Cache-Control` | `cron/run/route.ts`, `search/tutors/[id]/route.ts` |
| **Medium** | Audit Trail & Backup (§16.2, §16.5) | Missing `writeAuditLog` on profile/lead/complaint events and agency deletion snapshot; no runnable Hostinger backup script; missing `tutor_ratings` future schema (§16.6) | Added audit events, historical agency snapshot, `scripts/backup.sh`, updated `DEPLOYMENT_HOSTINGER.md`, added Migration `013`, updated `.gitignore` | Multiple routes, `scripts/backup.sh`, `013_tutor_ratings_schema.sql`, `.gitignore` |
| **Low** | Storage Encryption Option (§16.1) | Hostinger local uploads stored unencrypted on disk (outside `public_html`) | Added optional transparent AES-256-GCM (`GKE1` header) via `DOC_ENCRYPTION_KEY` env var | `src/lib/server/storage.ts`, `.env.example` |

---

## 3. Executed Verification Evidence

Executed locally on **2026-12-25** (no local MySQL/Docker/SMTP/MSG91/ClamAV available):
- `npm audit --audit-level=high`: **0 vulnerabilities** (`info: 0, low: 0, moderate: 0, high: 0, critical: 0`).
- `npm run typecheck` & `npm run lint` (`tsc --noEmit`): **PASS** (0 errors).
- `npm run test:unit`: **45/45 PASS** (`fail 0`, `duration_ms ~319`).
- `npm run test:coverage`: **91.71% line coverage**, `85.71%` function coverage (`auth-crypto.ts`: `97.62%`, `matching-utils.ts`: `98.33%`, `metrics.ts`: `96.84%`, `cache.ts`: `96.63%`, `config-schema.ts`: `93.88%`, `password.ts`: `92.52%`, `storage.ts`: `41.60%` — disk I/O helpers unexercised by pure unit tests).
- `npm run test:e2e:coverage`: **27/27 routes covered**.
- `npm run db:migrate:dry`: **PASS** — 13 migration files (`001`, `003`–`014`).
- `npm run db:verify:static`: **PASS** — expected `v014`: **42 tables, 2 views, 8 triggers**.
- `npm run db:seed:dry`: **PASS** — `reference_data_v1` (22 statements).
- `npm run build`: **PASS** — **89/89 static pages** generated.
- `bash -n scripts/backup.sh`: **PASS**.
- Local ephemeral `smoke-test.mjs` (`127.0.0.1:3099`, `NEXT_PUBLIC_USE_MOCK_FALLBACK=false`, no MySQL, ephemeral `JWT_SECRET`, `EXPECT_AUTH_DISABLED=true`): **113 passed**, **4 search-data checks failed closed with `503`** (expected without MySQL or mock fallback).

**NOT VERIFIED locally** (must run via CI / live staging before production sign-off):
1. Live MySQL 8.0 / MariaDB execution of migrations `009`–`016` (`mysql-integration` CI job).
2. Live authenticated Playwright E2E flows across all roles (`post-deploy-qa.yml` on `https://qa.gurukhojo.com`).
3. Live SMTP / MSG91 / ClamAV / off-host backup sync & quarterly restore drill.
4. Load testing (k6/Locust) and 1,000-iteration MySQL concurrency harnesses (§18.12).

---

## 4. Production Readiness Verdict

**Status: Code-Ready for Staging PR (`test` → `qa`), NOT YET Final-Signed for Production** until:
1. Changes are committed and pushed on `test`, PR `test` → `qa` passes GitHub Actions `verify`, `mysql-integration`, and `post-deploy-qa.yml` on `https://qa.gurukhojo.com`.
2. Operator launch items in [KNOWN_ISSUES.md](./KNOWN_ISSUES.md) and [PRODUCTION_DEPLOYMENT.md](./PRODUCTION_DEPLOYMENT.md) are completed (`NEXT_PUBLIC_CONTACT_EMAIL`, `DOC_ENCRYPTION_KEY`, backup cron, DPO/legal notices, real verified tutors).
