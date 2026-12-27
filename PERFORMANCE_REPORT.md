# GuruKhojo — Performance Report

**Date:** 2026-12-27  
**Measurement Method:** Local production build (`next start`, Turbopack, `EXPECT_NO_DB=true`), Playwright Chromium at `1440×900`, `waitUntil: "networkidle"`.  
**Tooling Caveat:** Lighthouse CLI is **not installed** in this environment; no Lighthouse scores or CWV lab ratings are reported. Measurements below reflect real Chromium Navigation/Paint/Resource Timing APIs from localhost loopback (no WAN/TLS RTT or live MySQL latency).

---

## 1. Before vs After Route Metrics (Local Chromium)

| Route | Status | TTFB Before → After | FCP Before → After | DCL Before → After | Load Before → After |
|---|---|---|---|---|---|
| `/` | 200 | `12ms` → `2ms` | `84ms` → `96ms` | `82ms` → `52ms` | `100ms` → `92ms` |
| `/about` | 200 | `5ms` → `2ms` | `40ms` → `28ms` | `26ms` → `17ms` | `27ms` → `18ms` |
| `/search` | 200 | `3ms` → `3ms` | `32ms` → `32ms` | `18ms` → `18ms` | `19ms` → `19ms` |
| `/auth` | 200 | `5ms` → `3ms` | `36ms` → `36ms` | `24ms` → `24ms` | `25ms` → `24ms` |
| `/privacy` | 200 | `8ms` → `10ms` | `40ms` → `44ms` | `24ms` → `25ms` | `25ms` → `26ms` |
| `/terms` | 200 | `5ms` → `4ms` | `40ms` → `40ms` | `25ms` → `25ms` | `26ms` → `26ms` |
| `/disclaimer` | 200 | `4ms` → `4ms` | `36ms` → `40ms` | `22ms` → `22ms` | `24ms` → `24ms` |
| `/acceptable-use` | 200 | `5ms` → `4ms` | `36ms` → `40ms` | `21ms` → `22ms` | `22ms` → `24ms` |
| `/intellectual-property` | 200 | `5ms` → `4ms` | `40ms` → `44ms` | `23ms` → `22ms` | `24ms` → `24ms` |
| `/contact` | 200 | `4ms` → `4ms` | `40ms` → `40ms` | `23ms` → `24ms` | `24ms` → `25ms` |
| `/data-rights` | 200 | `3ms` → `3ms` | `28ms` → `40ms` | `16ms` → `24ms` | `16ms` → `25ms` |

*(Cold-to-warm variance on localhost is ±2–12ms. Asset transfer sizes measured accurately on `/` after audit: **JS `198 KB`, CSS `11 KB`, Font `47 KB` (`display: "swap"`), Images `24 KB`** — unchanged lean bundle footprint.)*

---

## 2. Backend, Database & Build Optimizations Applied

1. **12 Additive MySQL Indexes (`database/mysql/migrations/018_perf_indexes.sql`):**
   - `platform_settings`: `idx_sp_module_key`
   - `audit_logs`: `idx_audit_action_created`, `idx_audit_action_ip_created`
   - `otp_verifications`: `idx_otp_chan_dest_created`, `idx_otp_created_at`
   - `lead_events`: `idx_le_event_type_lead`
   - `profile_change_requests`: `idx_pcr_status_created`, `idx_pcr_tutor_field_status`
   - `subject_addition_requests`: `idx_sar_status_created`
   - `feedback_items`: `idx_feedback_created_at`
   - `notifications`: `idx_notif_user_created`
   - `leads`: `idx_leads_agency_status`
   - Expected benefit: eliminates full-table scans on OTP hourly limits, audit retention archival, admin queues, notification lists, and agency lead filtering *(not benchmarked with `EXPLAIN` locally due to absent MySQL instance)*.
2. **Removed N+1 DB Query:** Eliminated redundant `isTutorAtDensityCap` call inside `waitlist_promotion` (`src/lib/server/jobs.ts`).
3. **Bounded `staff_permissions` Query:** Added `WHERE user_id IN (?)` (`src/app/api/v1/admin/staff/route.ts`).
4. **Reduced Row-Lock Hold Time:** Moved CPU-heavy `scrypt` `hashPassword()` outside `FOR UPDATE` DB lock in `src/app/api/v1/auth/password/set/route.ts`.
5. **Search Cache Coherency:** Invalidated `search:tutors:` cache on verified tutor edits to searchable fields (`src/app/api/v1/tutor/profile/route.ts`).
6. **Font Display Swap:** Added `display: "swap"` on `Inter` (`src/app/layout.tsx`) to avoid invisible text during slow mobile font loads.
7. **Build Speed & Cleanliness:** `next build` compiled cleanly in **`729ms`**, TypeScript in **`1730ms`**, and static generation (**94/94 pages**) in **`192ms`** with zero warnings.
8. **Payload Projection:** Replaced `SELECT *` with explicit columns in `src/app/api/v1/admin/feedback/route.ts`.
9. **Memory DoS Protection:** Extended `readBoundedJson()` (64 KiB cap) to `auth/password/forgot`, `auth/password/reset`, `cron/run`, and `privacy/[type]`.

---

## 3. Recommended Post-Deployment Performance Checks

- Run `EXPLAIN` on staging MySQL after migration `018` for OTP hourly count, admin verification/feedback/audit queues, and agency lead queries.
- Run Lighthouse (mobile & desktop) against `https://qa.gurukhojo.com` and `https://gurukhojo.com` after deployment to capture real WAN LCP/CLS/INP/TTFB metrics.
