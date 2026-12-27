# GuruKhojo — Application Remediation Log

**Audit Date:** 2026-12-27  
**Branch:** `test` (uncommitted; prior security/PQC/license work preserved)

---

## Summary

- **Actionable issues discovered in this mission:** 44 (39 fixed code/SQL/test items, 1 verified non-issue [`@types/nodemailer`], 4 intentionally retained/deferred items documented in `TECHNICAL_DEBT.md`).
- **Security/PQC regressions:** 0 (`npm audit --audit-level=low`: 0 vulnerabilities, `npm run sbom:check`: 133/133 components intact, PQC/crypto-agility test suites pass).

---

## 1. Backend & API Fixes

1. **Rate-limit bucket isolation (`src/lib/server/rate-limit.ts` + 3 routes):**
   - Added `:ip:` and `nearest_area:` to `isIpScopedKey()`.
   - Standardized prefixes: `privacy_ip:` (`src/app/api/v1/privacy/[type]/route.ts`), `nearest_area_ip:` (`src/app/api/v1/search/nearest-area/route.ts`), `search_detail_ip:` (`src/app/api/v1/search/tutors/[id]/route.ts`).
   - Verified at runtime with a 5,200-key IP flood regression test proving account-scoped buckets are never evicted.
2. **Row-locked tutor state mutations (`src/app/api/v1/admin/tutors/[id]/suspend/route.ts`):**
   - Kept the `FOR UPDATE` transaction open through `RESET_PENALTY`, `MARK_BUSY`/`MARK_AVAILABLE`, `SUSPEND`/`REINSTATE`, and session revocation before committing.
3. **Abuse-flagged and reopened lead safety (`src/lib/server/jobs.ts`, `src/lib/server/lead-engine.ts`):**
   - Excluded leads containing `[ABUSE_FLAGGED:` from automated matching/claiming.
   - Updated SLA expiry step 1f to use `COALESCE(reopened_at, created_at)` instead of `created_at` alone.
   - Removed redundant `isTutorAtDensityCap` N+1 lookup in `waitlist_promotion`.
4. **Admin leads, KPI, and verification consistency:**
   - `src/app/api/v1/admin/leads/route.ts`: allowlisted `status` on `GET`, selected `l.escalated_at`, cleared `stale_flagged_at`/`escalated_at` & refreshed `expiry_at` on `POST`.
   - `src/app/api/v1/admin/leads/[id]/reassign/route.ts`: blocked `CLOSED`/`CONVERTED`/`EXPIRED_SLA` reassignment (`409`); returned real post-`matchLead` status (`ASSIGNED`/`UNASSIGNED`) on reopen; removed redundant conditional SQL.
   - `src/app/api/v1/admin/kpi/route.ts`: switched escalated KPI to `escalated_at IS NOT NULL AND status IN ('UNASSIGNED','ASSIGNED') AND deleted_at IS NULL`.
   - `src/app/api/v1/admin/verification-queue/route.ts`: filtered `AND status <> 'REJECTED'` on `tutor_documents`.
   - `src/app/api/v1/admin/tutors/[id]/verify/route.ts`: stopped revoking sessions on `WAITLIST`.
5. **Staff scoping, cache invalidation, onboarding fallback, and hygiene:**
   - `src/app/api/v1/admin/staff/route.ts`: bounded `staff_permissions` query with `WHERE user_id IN (?)`; narrowed `platformOnly` to `["DOC_VERIFICATION", "FEEDBACK_MGMT", "STUDENT_LEADS"]`.
   - `src/app/api/v1/tutor/profile/route.ts`: invalidated `search:tutors:` cache on verified tutor edits to `bio`/`years_experience`/`teaching_mode`/`class_type`; normalized catch status to `500 INTERNAL_ERROR`.
   - `src/app/api/v1/admin/agencies/route.ts`: added `sendSms` fallback when SMTP is unavailable.
   - `src/app/api/mcp/route.ts`: forwarded `cf-connecting-ip`.
   - `src/app/api/v1/admin/feedback/route.ts`: replaced `SELECT *` with explicit column list.
   - `src/app/api/v1/auth/session/route.ts`: standardized `404` on `apiError()`.
   - `src/app/api/v1/auth/password/set/route.ts`: moved `hashPassword()` outside `FOR UPDATE` row lock.
   - `src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts` & `src/app/api/v1/admin/users/[id]/route.ts`: removed unused `sha256Hex` imports.
   - `src/app/api/v1/auth/password/forgot/route.ts`, `reset/route.ts`, `cron/run/route.ts`, `privacy/[type]/route.ts`: replaced unbounded `req.json()` with `readBoundedJson()`.

---

## 2. Database Migration

- Created **`database/mysql/migrations/018_perf_indexes.sql`** (12 strictly additive, non-destructive indexes):
  - `idx_sp_module_key`, `idx_audit_action_created`, `idx_audit_action_ip_created`, `idx_otp_chan_dest_created`, `idx_otp_created_at`, `idx_le_event_type_lead`, `idx_pcr_status_created`, `idx_pcr_tutor_field_status`, `idx_sar_status_created`, `idx_feedback_created_at`, `idx_notif_user_created`, `idx_leads_agency_status`.
- Verified statically via `npm run db:migrate:dry` (17 migrations) and `npm run db:verify:static` (`v018`: 42 tables, 2 views, 10 triggers, zero destructive SQL, zero drift).

---

## 3. Frontend & UX Fixes

- **`src/app/admin/trust-safety/page.tsx`**: wired `failedSources` error reporting; restored `Staff / Tutor Limit` inputs (`agStaffLimit`/`agTutorLimit`); added client validation on agency/staff/tutor forms; added `window.confirm` on suspend, warning, dismiss, and unblacklist actions; added unique `id`/`htmlFor` labels; disabled platform-only modules for agency-scoped staff; fixed 3 JSX closing-paren syntax issues caught by `tsc`.
- **`src/app/admin/verification/page.tsx`**: gated Approve/Waitlist/Reject on `role === "MAIN_ADMIN"` (view-only note for `STAFF`); added `window.confirm` on Waitlist.
- **`src/app/admin/settings/page.tsx`**: cleared `numericDrafts` on save/rollback; added `window.confirm` on rollback and high-risk disables (`auth_mode: "DISABLED"`, `auth_require_guardian_for_minors: false`, `feature_student_registration: false`, disabling providers); surfaced non-JSON failure in `testProvider`.
- **`src/app/admin/governance/page.tsx`**: surfaced `!areaRes.ok`/`!updRes.ok` errors; added unique `id`/`htmlFor` on 14 previously unlabeled controls; added `min`/`max` bounds on lat/lng and capped `raiseCap` at `500`; added `window.confirm` on disabling city/area; fixed duplicate React key on `allSubjects`.
- **`src/app/admin/page.tsx`**: switched escalated alert filter to `Boolean(r.escalated_at)` & active status; added `loadDashboard` callback, error banner Retry button, and honest `error` status badge.
- **`src/app/admin/leads/page.tsx`**: cleared `confirmReopen[leadId]` after reopen; displayed server-returned status in toast; added `window.confirm` before reassigning `ACCEPTED`/`DEMO_SCHEDULED` leads.
- **`src/app/agency/page.tsx`**: surfaced `!lRes.ok`/`!sRes.ok`/`!cRes.ok` partial failures; added client-side Indian mobile and email format validation.
- **`src/app/auth/page.tsx`**: fixed Step 3 handler guard (`step === 2 && ...`), added client OTP length checks, gated Step 3 Send Code during `resendCooldown > 0`, added `id="auth-guardian-contact"` + `htmlFor` + `autoComplete="off"`, added `autoComplete="tel-national"`/`"name"`, and showed `"Verifying…"` on Step 3 submit.
- **`src/app/tutor/page.tsx`**: added `window.confirm` on Reject Lead and Close Lead; disabled expired (`00:00`) offer buttons.
- **`src/app/tutor/wizard/page.tsx`**: aligned `yearsExp` max to `70` with integer validation; added `id`/`htmlFor` on `wizard-teaching-mode` & `wizard-class-type`; added `focus-within:ring-2` on all 4 `sr-only` file upload labels.
- **`src/app/tutor/profile/page.tsx` & `src/components/RedactionCanvas.tsx`**: added `focus-within:ring-2` on `sr-only` upload labels.
- **`src/app/staff/page.tsx`**: added `window.confirm` on Reject Doc.
- **`src/components/RequirementModal.tsx`**: reset `budgetMin`/`budgetMax`/`classFrequency` on modal open; added client OTP length checks (primary + guardian); added `autoComplete="name"`/`"email"`/`"tel-national"`.
- **`src/components/AppShell.tsx`**: added `aria-label="Sign out"`; hid orphaned section headers in `STAFF` filtered nav; added outside-click `mousedown` close handler (`notifMenuRef`) for the notification popover.
- **`src/lib/role-context.tsx`**: moved `fetch` `PATCH` in `markAllRead` outside the `setNotifications` updater using `notificationsRef`.

---

## 4. SEO, Build Hygiene & Regression Tests

- Created **`src/lib/seo.ts`** (`buildPageMetadata`) emitting full Open Graph (`type`, `locale`, `siteName`, `url`, `title`, `description`, `images`) and Twitter Card metadata (`card`, `title`, `description`, `images`) to overcome Next.js 16 shallow metadata merging. Applied across all 10 static public routes.
- Split **`src/app/tutors/[id]/page.tsx`** into a Server Component with `generateMetadata` (respecting `guest_browsing`, `is_verified = 1`, `account_status = 'ACTIVE'`) and **`src/app/tutors/[id]/TutorProfileClient.tsx`**.
- Updated **`next.config.ts`** to gate `turbopackPluginRuntimeStrategy: "workerThreads"` on Node `<24.13.1` or `HOSTINGER_TURBOPACK_WORKER_THREADS=true` (silencing Node 26 warning while preserving Hostinger sandbox compatibility).
- Added **`"type": "module"`** to `package.json` (eliminated `[MODULE_TYPELESS_PACKAGE_JSON]` warning).
- Added **`display: "swap"`** to `Inter` in `src/app/layout.tsx`.
- Added **`scripts/remediation-regressions.test.mts`** (8 tests) and updated `scripts/unit-test.mjs` for the `/tutors/[id]` client split.
