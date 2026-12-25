# Authentication & Authorization Security Audit

**Date:** 25 December 2026  
**Scope:** Full repository (`src/proxy.ts`, `src/lib/server/auth.ts`, all `/api/v1/**` routes, role portals, cookies, CSRF, OTP, and session handling).

---

## 1. Executive Summary
All critical and high-severity authentication and authorization issues identified in the audit were remediated directly in code and verified via automated checks. No known critical or high auth/IDOR vulnerabilities remain unresolved in the verified codebase.

## 2. Authentication Architecture
- **Method:** Mobile OTP-first (`otp_verifications`, salted SHA-256 hash, 5-min TTL, max 3 attempts, 5 req/hr/mobile + 20 req/hr/IP backpressure). Optional Hostinger SMTP email delivery.
- **Session:** HS256 JWT stored in an `HttpOnly; SameSite=Lax` cookie (`gk_jwt`, `Secure` in production), backed by SHA-256 token hash in MySQL `sessions` table for server-side revocation on logout.
- **Minor consent:** Mandatory `PARENTAL_CONSENT` OTP verified against `otp_verifications` when `declared_age < 18`.
- **Fail-closed production guard:** `JWT_SECRET` throws if missing/`CHANGE_ME` in `NODE_ENV=production`; `isDemoModeAllowed()` forbids demo OTP bypass in production.

## 3. Authorization Architecture
- **Page-level (`src/proxy.ts`):** Verifies HS256 JWT signature & expiry and enforces role-to-portal mapping (`/admin/*`, `/staff/*`, `/agency/*`, `/tutor/*`, `/student/*`). Public routes remain accessible anonymously.
- **API-level (`requireAuth`):** Every protected endpoint checks valid JWT signature, expiry, live unrevoked MySQL `sessions` row, `account_status` (rejects `SUSPENDED`/`DELETED`), and allowed role list.
- **Row-level ownership:** Enforced in SQL for student/tutor/agency lead reads, cancellations, and status updates.

## 4. Vulnerabilities Discovered & Fixed

| Severity | Vulnerability | Location | Root Cause & Fix |
|---|---|---|---|
| **Critical** | Forged cookie bypass & missing role check on portal pages | `src/proxy.ts` | Previously checked cookie presence only. Now verifies HS256 JWT signature + expiry via `verifyJwt()`, clears invalid cookies, and enforces role-to-prefix RBAC. |
| **High** | IDOR on `GET /api/v1/leads/[id]` and `DELETE /api/v1/leads/[id]` | `src/app/api/v1/leads/[id]/route.ts` | Missing ownership check allowed any authenticated user to read or any student to cancel another user's lead. Now checks `student_user_id`, `tutor_user_id`, `agency_user_id` (or `MAIN_ADMIN`). |
| **High** | IDOR on `PATCH /api/v1/leads/[id]/status` | `src/app/api/v1/leads/[id]/status/route.ts` | Missing ownership check allowed any tutor/agency to mutate another's lead status. Now restricts updates to owning tutor/agency or `MAIN_ADMIN`. |
| **Medium** | Missing CSRF Origin check on lead delete/status mutations | `src/app/api/v1/leads/[id]/route.ts`, `status/route.ts` | Added `isSameOriginRequest(req)` returning `403` on cross-origin requests. |
| **Previously Fixed** | Production demo OTP bypass, unverified minor guardian OTP, `localStorage` JWT XSS risk, default `MAIN_ADMIN` UI role | `auth.ts`, `otp/verify`, `auth/page.tsx`, `role-context.tsx`, `AppShell.tsx` | All closed and locked down with regression tests. |

## 5. Remaining Risks & Recommendations
- **Live MySQL session tests:** Run GitHub Actions `mysql-integration` job against real `mysql:8.0` to exercise multi-user IDOR and session revocation against live rows.
- **JWT algorithm / key rotation:** Support rotating `JWT_SECRET` via a `kid` claim if scaling to multiple operators.
- **Rate limiter scope:** Per-instance in-memory IP limiter suits a single Hostinger Node.js instance; swap to shared Redis if horizontally scaling later.
