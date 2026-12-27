# GuruKhojo — Complete Application Audit

**Project:** GuruKhojo (`https://gurukhojo.com`, staging `https://qa.gurukhojo.com`)  
**Repository:** `https://github.com/dhirajnavghare/gurukhojo.com`  
**Branch Audited:** `test` (uncommitted working tree, 119 modified/untracked paths including prior security/PQC/license work and the 10 remediation reports)  
**Stack:** Next.js `16.5.3` (Turbopack), React `19.3.1`, TypeScript `5.7`, Tailwind CSS `4.1`, MySQL 8 (`mysql2`), Nodemailer `11.4.0` (`MIT-0`)  
**Audit Date:** 2026-12-27  
**License:** `AGPL-3.0-only`

---

## 1. Executive Summary

This remediation audit inspected the frontend portals, public marketing/legal routes, API endpoints, database schema and migrations (`001`–`018`), background jobs, lead-matching engine, adaptive configuration system, SEO metadata, build configuration, and automated test suite. All actionable code defects identified in scope were remediated in place without redesigning the application or reverting prior security/PQC/license hardening.

**Important environment boundaries:** Local verification ran on Node `v26.13.0`, OpenSSL `4.1.0`, and Playwright **Chromium** against a production `next start` server without a local MySQL database (`EXPECT_NO_DB=true`). Live MySQL migration execution, Firefox/WebKit cross-browser runs, Lighthouse CLI audits, and authenticated live-DB E2E write tests require CI (`mysql-integration`) or staging (`qa.gurukhojo.com`) and are explicitly marked unverified locally.

---

## 2. Architecture & Route Inventory

- **App Router Pages (28/28 mapped in `scripts/check-e2e-coverage.mjs`):**
  - Public: `/`, `/about`, `/search`, `/tutors/[id]`, `/auth`, `/contact`, `/privacy`, `/terms`, `/disclaimer`, `/acceptable-use`, `/intellectual-property`, `/data-rights`
  - Student: `/student`
  - Tutor: `/tutor`, `/tutor/wizard`, `/tutor/profile`, `/tutor/schedule`
  - Agency: `/agency`, `/agency/staff`, `/agency/onboarding`
  - Staff: `/staff`
  - Admin: `/admin`, `/admin/leads`, `/admin/verification`, `/admin/governance`, `/admin/trust-safety`, `/admin/feedback`, `/admin/settings`
- **API Endpoints:** Auth (OTP request/verify, password login/forgot/reset/set, session, logout), Capabilities, Search (data, tutors, detail, nearest-area), Leads & assignments (submit, status, accept, reject, flag, delete), Tutor (profile, availability, busy slots, documents, download, complaints, subjects request, submit-for-verification, update-request), Student profile, Agency (tutors, leads, staff, complaints, setup), Staff (redaction queue, documents), Admin (KPI, leads, reassign, verification-queue, verify, suspend, governance, areas, subjects, agencies, staff, students, tutors, blacklist, complaints, resolve, feedback, update-requests, approve, privacy-requests, resolve, users, config, rollback, providers/test, audit-logs), Privacy (consents, access/erasure/grievance), Health/Ready, Cron, MCP.
- **Database Schema (`database/mysql/migrations/`):** 17 ordered SQL migrations (`001`, `003`–`018`; `002` historically absent/superseded), yielding **42 tables, 2 views, 10 triggers**.
- **Agent & Machine-Readable Endpoints:** `/llms.txt`, `/index.md`, `/.well-known/mcp/server-card.json`, `/api/mcp`, `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`, `/manifest.json`.

---

## 3. Issues Discovered (Categorized by Domain & Severity)

### Total Issues Discovered in This Remediation Pass: **44** (9 High, 18 Medium, 17 Low/Hygiene)

*(Note: 34 security/PQC findings from the preceding hardening mission are tracked separately in `SECURITY_AUDIT.md` and `SECURITY_REMEDIATION.md`, with 24 fixed prior to this pass and zero regressions introduced here.)*

#### A. Backend, Concurrency, Lead Engine & Security Integration (16 items)
| # | Severity | Location | Finding | Status |
|---|---|---|---|---|
| B-1 | High | `src/lib/server/rate-limit.ts`, `privacy/[type]`, `nearest-area`, `search/tutors/[id]` | IP-scoped keys (`privacy:ip:`, `nearest_area:`, `search_detail:`) risked evicting account lockout buckets or missing `:ip:` prefix handling | Fixed |
| B-2 | High | `src/app/api/v1/admin/tutors/[id]/suspend/route.ts` | Row-lock transaction exited early before completing `RESET_PENALTY`/`MARK_BUSY`/`SUSPEND`/`REINSTATE` mutations and session revocation | Fixed |
| B-3 | High | `src/lib/server/jobs.ts`, `src/lib/server/lead-engine.ts` | Abuse-flagged leads (`[ABUSE_FLAGGED:`) could be swept/claimed by background matching jobs | Fixed |
| B-4 | High | `src/lib/server/jobs.ts` | Step 1f lead SLA expiry ignored `reopened_at` and used `created_at` only, causing immediately expired reopened leads | Fixed |
| B-5 | Medium | `src/app/api/v1/admin/leads/route.ts` | Unallowlisted `status` query param; omitted `escalated_at`; `POST` did not clear `stale_flagged_at`/`escalated_at` or refresh `expiry_at` | Fixed |
| B-6 | Medium | `src/app/api/v1/admin/leads/[id]/reassign/route.ts` | Allowed reassigning terminal `CLOSED`/`CONVERTED`/`EXPIRED_SLA` leads; returned hardcoded status on reopen instead of post-match status | Fixed |
| B-7 | Medium | `src/app/api/v1/admin/kpi/route.ts` | Escalated KPI count relied on fragile note substring instead of `escalated_at IS NOT NULL` on active leads | Fixed |
| B-8 | Medium | `src/app/api/v1/admin/verification-queue/route.ts` | Included `REJECTED` documents in tutor verification queue counts/rows | Fixed |
| B-9 | Medium | `src/app/api/v1/admin/tutors/[id]/verify/route.ts` | `WAITLIST` decision revoked active tutor sessions unnecessarily | Fixed |
| B-10 | Medium | `src/app/api/v1/admin/staff/route.ts` | Unbounded `staff_permissions` query; `platformOnly` filter inadvertently blocked agency staff `TUTOR_LEADS`/`COMPLAINT_MGMT` permissions | Fixed |
| B-11 | Medium | `src/app/api/v1/tutor/profile/route.ts` | Editing verified tutor bio/experience/mode/class type did not invalidate `search:tutors:` cache; catch returned wrong status | Fixed |
| B-12 | Medium | `src/app/api/v1/admin/agencies/route.ts` | No `sendSms` fallback when SMTP is unconfigured during agency onboarding | Fixed |
| B-13 | Low | `src/app/api/mcp/route.ts` | Missing `cf-connecting-ip` forwarding header | Fixed |
| B-14 | Low | `src/app/api/v1/admin/feedback/route.ts` | `SELECT *` instead of explicit column projection | Fixed |
| B-15 | Low | `src/app/api/v1/auth/session/route.ts`, `password/set/route.ts` | Non-standard `404` JSON shape; `hashPassword()` executed inside `FOR UPDATE` DB lock | Fixed |
| B-16 | Low | `privacy-requests/[id]/resolve`, `admin/users/[id]`, `auth/password/{forgot,reset}`, `cron/run`, `privacy/[type]` | Unused `sha256Hex` imports; unbounded `req.json()` on 4 endpoints | Fixed |

#### B. Frontend Functionality, State, Validation & Confirmation UX (16 items)
| # | Severity | Location | Finding | Status |
|---|---|---|---|---|
| F-1 | High | `src/app/admin/trust-safety/page.tsx` | Partial load failures were tracked (`failedSources`) but not surfaced; missing `Staff / Tutor Limit` form fields in `createAgency` (regression caught & fixed); missing client validation & suspend confirmations | Fixed |
| F-2 | High | `src/app/admin/verification/page.tsx` | Mutating Approve/Waitlist/Reject controls visible to `STAFF` instead of gated to `MAIN_ADMIN`; missing confirm on Waitlist | Fixed |
| F-3 | High | `src/app/auth/page.tsx` | Step 3 silent no-op edge case; missing client OTP length check; resend button not gated during cooldown; Step 3 loading label static; missing `id`/`htmlFor`/`autoComplete` | Fixed |
| F-4 | High | `src/lib/role-context.tsx` | `markAllRead` invoked network `PATCH` inside React `setNotifications` state updater (impure side effect) | Fixed |
| F-5 | High | `src/app/admin/leads/page.tsx` | `confirmReopen` checkbox persisted after reopen; toast did not show actual server status; no confirmation before overriding `ACCEPTED`/`DEMO_SCHEDULED` leads | Fixed |
| F-6 | Medium | `src/app/admin/page.tsx` | Escalated alert list used note substring instead of `escalated_at`; missing `!leadsRes.ok` error display and Retry button | Fixed |
| F-7 | Medium | `src/app/admin/settings/page.tsx` | Stale `numericDrafts` persisted after save/rollback; non-JSON provider test error swallowed; no confirm on rollback or high-risk disables | Fixed |
| F-8 | Medium | `src/app/admin/governance/page.tsx` | Swallowed `!areaRes.ok`/`!updRes.ok` errors; 14 unlabeled controls; missing lat/lng bounds & cap ceiling; duplicate React key; no confirm on disabling city/area | Fixed |
| F-9 | Medium | `src/app/agency/page.tsx` | Swallowed `!lRes.ok`/`!sRes.ok`/`!cRes.ok` failures; missing client mobile/email regex validation on tutor creation | Fixed |
| F-10 | Medium | `src/components/RequirementModal.tsx` | `budgetMin`/`budgetMax`/`classFrequency` did not reset when reopening modal; missing client OTP length check and `autoComplete` hints | Fixed |
| F-11 | Medium | `src/app/tutor/page.tsx` | No confirm on Reject Lead / Close Lead; expired `00:00` offer buttons remained clickable | Fixed |
| F-12 | Low | `src/app/tutor/wizard/page.tsx` | Unlabeled `teachingMode`/`classType` selects; `yearsExp` max `60` without integer validation; `sr-only` file labels lacked `focus-within:ring-2` | Fixed |
| F-13 | Low | `src/app/tutor/profile/page.tsx`, `src/components/RedactionCanvas.tsx` | `sr-only` upload labels lacked `focus-within:ring-2` keyboard focus ring | Fixed |
| F-14 | Low | `src/app/staff/page.tsx` | Reject Doc button lacked confirmation prompt | Fixed |
| F-15 | Low | `src/components/AppShell.tsx` | Workspace Sign Out lacked `aria-label`; orphaned section headers in `STAFF` filtered nav; `notifOpen` popover did not close on outside click | Fixed |
| F-16 | Low | `src/app/admin/trust-safety/page.tsx` | Unlabeled inputs across blacklist/agency/staff/tutor forms; platform-only checkboxes enabled for agency-scoped staff; JSX brace errors caught by `tsc` and fixed | Fixed |

#### C. Database Performance, SEO, Build Warnings & Unfinished/Out-of-Scope Gaps (12 items)
| # | Severity | Location | Finding | Status |
|---|---|---|---|---|
| D-1 | Medium | `database/mysql/migrations/018_perf_indexes.sql` | 12 missing composite/covering indexes for settings, audit logs, OTP limits, lead events, update requests, subject requests, feedback, notifications, and agency leads | Fixed (static verified; live MySQL pending CI/deploy) |
| D-2 | Medium | Public routes (`page.tsx`, `search`, `about`, `contact`, `privacy`, `terms`, `disclaimer`, `acceptable-use`, `intellectual-property`, `data-rights`) | Next.js 16 shallow `openGraph` merge dropped `images`, `type`, `locale`, `siteName`, and Twitter cards from child routes | Fixed |
| D-3 | Medium | `src/app/tutors/[id]/page.tsx` | Client-only page lacked dynamic `generateMetadata`, canonical URL, and OG tags | Fixed (split with `TutorProfileClient.tsx`) |
| D-4 | Low | `src/lib/server/jobs.ts` | Redundant `isTutorAtDensityCap` N+1 lookup in `waitlist_promotion` | Fixed |
| D-5 | Low | `next.config.ts` | Unconditional `turbopackPluginRuntimeStrategy: "workerThreads"` emitted Node 26 warning | Fixed (gated on Node `<24.13.1` or env flag) |
| D-6 | Low | `package.json` | Missing `"type": "module"` triggered Node `[MODULE_TYPELESS_PACKAGE_JSON]` warning | Fixed |
| D-7 | Low | `src/app/layout.tsx` | `Inter` font missing explicit `display: "swap"` | Fixed |
| D-8 | Info | `public/manifest.json` | Duplicate alongside `src/app/manifest.webmanifest` — intentionally retained because `scripts/smoke-test.mjs` asserts `GET /manifest.json -> 200` | Open (Low, documented) |
| D-9 | Info | Feedback intake | `feedback_items` has admin `GET`/`PATCH` endpoints but no public `POST` submission endpoint | Open (Low, feature scope) |
| D-10 | Info | Tutor ratings (`013_tutor_ratings_schema.sql`) | Blueprint §16.6 post-MVP enhancement: schema exists, UI/API intentionally deferred | Open (Info, post-MVP) |
| D-11 | Info | Dark-mode SSR FOUC | `data-theme="dark"` is applied in `useEffect` (avoids expanding CSP with inline scripts), causing brief light flash before hydration | Open (Low, CSP trade-off) |
| D-12 | Info | `@types/nodemailer` | Verified `nodemailer@11.4.0` ships `types: undefined`; `@types/nodemailer` must stay | Resolved (no change needed) |

---

## 4. Blueprint (§§16.2, 16.5, 16.6, 17.1–17.6) Alignment Snapshot

- **§16.2 Audit Logging:** Tamper-evident `audit_logs` table with `trg_audit_no_delete` / `trg_audit_no_update` triggers and configurable `audit_log_retention_months` (default `12`) enforced by `audit_archival` job in `src/lib/server/jobs.ts`.
- **§16.5 Data Backup Policy:** Fail-closed encrypted backups (`scripts/backup.sh` + `scripts/crypto-backup.mjs`, `GKB2`/`GKPQ`). Actual 6h/daily scheduling and off-site S3 retention are external hosting configuration.
- **§16.6 Future Enhancement (Tutor Ratings):** Schema provisioned in `013_tutor_ratings_schema.sql`; UI/API intentionally disabled post-MVP.
- **§17.1 Verified vs Active:** Separate columns updated atomically on approval; `WAITLIST` no longer revokes tutor sessions.
- **§17.2 Round-Robin Cursor:** Adapted from Redis to MySQL transactional state (`round_robin_cursors`) for Hostinger Premium hosting compatibility.
- **§17.3 Top-5 + Round-Robin:** 3-stage pipeline (`40%` response, `30%` acceptance, `15%` completeness, `15%` distance) in `src/lib/server/lead-engine.ts`.
- **§17.4 Granular Busy Schedule:** `tutor_busy_slots` indexed on `(tutor_id, day_of_week)` (`014_busy_slots_composite_index.sql`).
- **§17.5 OTP Session Persistence:** HttpOnly JWT cookie validated first (`401`) on lead submission.
- **§17.6 Inactivity vs Availability vs Account Status:** Three separate columns checked by `v_matchable_tutors` / `lead-engine.ts`, maintained by `inactivity_checker` and `busy_expiry` jobs. *(MySQL Haversine + B-tree indexes replace PostgreSQL `earthdistance` GiST.)*
