# GuruKhojo — Functionality & Test Matrix

**Audit Date:** 2026-12-25  
**Legend:**  
- **PASS** — Code verified AND automated local test/build/smoke check executed cleanly.  
- **NOT VERIFIED** — Implemented and code-verified, but end-to-end execution requires live MySQL / SMTP / MSG91 / ClamAV / Playwright staging credentials (never falsely marked PASS).  
- **NOT IMPLEMENTED** — Deferred optional capability.

---

## 1. All 27 Page Routes Inventory

| Route | Role | Expected Behaviour | Automated Coverage | Status |
|---|---|---|---|---|
| `/` | PUBLIC | Live marketplace homepage, CTAs, zero demo wording | Build + Smoke `200` + E2E coverage | PASS |
| `/search` | PUBLIC | Subject/board/class/mode/area + GPS nearest-area tutor search, shortlist/compare | Build + Smoke `200` + E2E coverage | PASS *(DB query **NOT VERIFIED** live)* |
| `/tutors/[id]` | PUBLIC | Verified tutor profile, no phone/email/GPS leaked, Post Requirement modal | Build + Smoke + E2E coverage | PASS *(DB query **NOT VERIFIED** live)* |
| `/auth` | PUBLIC | Adaptive OTP (Email/SMS) + optional Password login/reset + guardian OTP | Build + Smoke `200` + E2E coverage | PASS *(live email/SMS send **NOT VERIFIED**)* |
| `/privacy`, `/terms`, `/disclaimer`, `/acceptable-use`, `/intellectual-property` | PUBLIC | Legal notices, canonical URLs, OG metadata | Build + Smoke `200` + SEO check | PASS |
| `/contact` | PUBLIC | Operator & grievance officer contact page | Build + Smoke `200` + SEO check | PASS *(operator env vars still to be filled)* |
| `/data-rights` | PUBLIC / AUTH | Consent history, data access/erasure requests, public grievance form | Build + Smoke `200` + mock-leak guard | PASS *(DB submission **NOT VERIFIED** live)* |
| `/student` | STUDENT | Saved profile editor, submitted leads list, cancel, complaint filing | Proxy redirect + E2E coverage | NOT VERIFIED *(needs live MySQL + student login)* |
| `/tutor` | TUTOR | Assigned leads, accept/reject, contact reveal post-accept, Demo/Convert/Close, Flag Abuse, Complaints respond | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/tutor/wizard` | TUTOR | 4-step onboarding, per-subject qualification docs, Subject Addition Request, submit for review | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/tutor/profile` | TUTOR | Editable bio, photo upload, service areas (max 5, single-city), locked-field update request | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/tutor/schedule` | TUTOR | Coarse availability toggle + granular `tutor_busy_slots` CRUD | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/agency` | AGENCY_ADMIN / STAFF | Agency leads, affiliated tutors (create, mark busy, direct_access), agency complaints | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/agency/onboarding` | PUBLIC w/ token | 48h setup token validation, address, optional GSTIN, activation | Build + E2E coverage | NOT VERIFIED |
| `/agency/staff` | AGENCY_ADMIN | Agency-scoped staff CRUD enforcing `staff_limit` | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/staff` | STAFF / MAIN_ADMIN | Platform manual redaction queue, original doc download, 10m lock takeover | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/admin` | MAIN_ADMIN | KPI dashboard, Open Leads, 6-state pipeline, fairness monitor, City/Agency conversion rates, §15.6 health card | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/admin/verification` | MAIN_ADMIN / STAFF | Verification queue with doc download links, mandatory rejection reason, Approve/Waitlist/Reject | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/admin/leads` | MAIN_ADMIN / STAFF | Pipeline table, Admin override/reassign (incl. `ACCEPTED`/`CONVERTED`), reopen | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/admin/governance` | MAIN_ADMIN | 4-tier subjects, cities toggle, areas (+lat/lng), density caps add/remove, update requests | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/admin/trust-safety` | MAIN_ADMIN | Complaints (verified checkbox, tutor response, warn/suspend/remove), blacklist, agencies, staff, tutors (incl. **Clear Penalty**), students, audit log | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/admin/feedback` | MAIN_ADMIN / STAFF | Feedback queue & replies | Proxy redirect + E2E coverage | NOT VERIFIED |
| `/admin/settings` | MAIN_ADMIN | Adaptive config toggles, validation, audit rollback, provider health test | Proxy redirect + E2E coverage | NOT VERIFIED |

---

## 2. Core Backend Workflow Scenarios

| Workflow | Expected Behaviour | Verified Evidence | Status |
|---|---|---|---|
| Lead Submission Auth Ordering (§17.5) | Missing/expired JWT returns `401` before body/feature checks | `security-audit.test.mts` + live smoke `401` | PASS |
| Minor Parental Consent (§19.3) | Undeclared, non-finite, or `< 18` age triggers `PARENTAL_CONSENT_REQUIRED` | `security-audit.test.mts` + code review | PASS *(live DB **NOT VERIFIED**)* |
| Rate Limits & OTP Lockout (§16.7) | `5/hr` OTP, `3/hr` leads, `10/hr` profile updates, 3rd failure invalidates OTP, SMS+Email lockout streak, `abuse_flags` upsert | `security-audit.test.mts` + unit tests | PASS *(live DB **NOT VERIFIED**)* |
| Document Security (§16.1) | Agency staff blocked (`403`), real bytes required, honest `virus_scan_ok`, virus reject notify + audit, signed download URLs + `DOC_ACCESSED`, optional AES-256-GCM | `real-modules.test.mts` + `security-audit.test.mts` | PASS *(live ClamAV **NOT VERIFIED**)* |
| Matching Engine & Busy Slots (§11.3, §17.4) | 3-stage filter/rank/RR, SQL `NOT EXISTS` on `tutor_busy_slots` (`idx_tbs_tutor_day`), newcomer slot-5 exploration | `real-modules.test.mts` + `migration-safety.test.mts` + `security-audit.test.mts` | PASS *(live MySQL **NOT VERIFIED**)* |
| Performance Metrics & Health (§15.5, §15.6) | 30-min response window, aged-out neutral reset, city/agency conversion %, cache hit rate, latency p95, OTP/SMS/Email/job/ClamAV metrics | `real-modules.test.mts` + `unit-test.mjs` | PASS *(live DB **NOT VERIFIED**)* |
| Password Login Reactivation & Penalty (§16.3) | Password login clears `is_inactive = 0`; 7-day penalty stays active until `penalty_expires_at` or `RESET_PENALTY`; inactivity SMS includes `?next=/tutor` | `security-audit.test.mts` | PASS *(live DB **NOT VERIFIED**)* |
| DPDP Erasure (§18.7) | Clears `full_name`, `email`, `mobile`, `password_hash`, `password_updated_at`, `staff_permissions`, private doc files, student contact PII | `security-audit.test.mts` | PASS *(live DB **NOT VERIFIED**)* |
| Migrations & Reference Seed | `001`, `003`–`014` valid & non-destructive; `reference_data_v1` idempotent with zero fake accounts | `db:migrate:dry`, `db:verify:static`, `db:seed:dry` | PASS *(live MySQL `009`–`014` **NOT VERIFIED**)* |
| Cron Endpoint | Rejects invalid bearer (`401`) and unknown job names (`400`) | `security-audit.test.mts` | PASS *(live Hostinger Cron run **NOT VERIFIED**)* |
| Dual-Channel `BOTH` OTP / TOTP MFA / Payments / WhatsApp / CAPTCHA | Optional future capabilities | Config flags present, default off | NOT IMPLEMENTED |
