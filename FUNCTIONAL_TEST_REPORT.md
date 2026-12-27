# GuruKhojo — Functional Test Report

**Date:** 2026-12-27  
**Environment:** Local macOS, Node `v26.13.0`, Playwright Chromium, production `next start` build (`NEXT_PUBLIC_USE_MOCK_FALLBACK=false`, `EXPECT_NO_DB=true`).

---

## 1. Automated Unit, Security & Regression Tests (`npm run test:unit`)

- **Result:** **60 / 60 passed** (`0` failed, `0` skipped, duration `830ms`)
- Test files executed:
  1. `scripts/unit-test.mjs` (legal, license `AGPL-3.0-only`, enums, mock-isolation, timezone, OWASP static checks, `generateMetadata` on `/tutors/[id]`)
  2. `scripts/real-modules.test.mts` (real TS modules: `types`, `cache`, `metrics`, `rate-limit`, `auth-crypto`, `matching-utils`, `pagination`, `env`)
  3. `scripts/config-matrix.test.mts` (12 adaptive configuration matrix cases)
  4. `scripts/security-audit.test.mts` (password policy, `scrypt`, reset tokens, CSRF, upload bounds)
  5. `scripts/migration-safety.test.mts` (sequence ordering, destructive SQL detector, schema manifest, idempotent seed)
  6. `scripts/crypto-pqc-security.test.mts` (`GKE2` keyring, `ML-KEM-768`, `ML-DSA-65`, `SLH-DSA`, `scrypt N=32768`, `Argon2id`, rate-limit isolation, backup `GKB2`/`GKPQ`)
  7. **`scripts/remediation-regressions.test.mts`** (8 new tests):
     - Runtime rate-limit isolation flood (5,200 `privacy_ip:`/`nearest_area_ip:`/`search_detail_ip:` keys cannot evict account lockout bucket)
     - Tutor suspend/reinstate keeps `FOR UPDATE` lock across all mutations
     - `jobs.ts` & `lead-engine.ts` exclude `[ABUSE_FLAGGED:` and use `COALESCE(reopened_at, created_at)`
     - Admin KPI, leads route, and `/admin` page rely on `escalated_at`
     - Admin verification queue gates mutating actions to `MAIN_ADMIN`
     - `readBoundedJson` enforced on `auth/password/forgot`, `auth/password/reset`, `cron/run`, `privacy/[type]`
     - `buildPageMetadata` emits complete Open Graph + Twitter image tags
     - `018_perf_indexes.sql` contains exactly 12 additive indexes and zero destructive SQL

---

## 2. Route Coverage Gate (`npm run test:e2e:coverage`)

- **Result:** **28 / 28 routes covered** in Playwright specs (`tests/e2e/public-read.spec.ts`, `portals-read.spec.ts`, `rbac-and-api.spec.ts`, `staging-writes.spec.ts`).

---

## 3. Live Smoke Suite (`scripts/smoke-test.mjs`, CI-Exact Env)

Ran against `http://127.0.0.1:3096` with `EXPECT_NO_DB=true`, `NEXT_PUBLIC_USE_MOCK_FALLBACK=false`, CI-only `JWT_SECRET`/`SMOKE_JWT_SECRET`, and dummy `SMTP_*`/`MSG91_AUTH_KEY` matching `.github/workflows/ci.yml`:
- **Result:** **`ALL 143 LIVE CHECKS PASSED.`**
- Confirmed coverage includes:
  - All public routes return `200`, `robots.txt`, `sitemap.xml`, `favicon.ico`, `manifest.json`, `manifest.webmanifest`, `/llms.txt`, `/.well-known/mcp/server-card.json`
  - Unauthenticated portal routes redirect to `/auth`
  - Forged `alg=none` JWT rejected (`-> /auth`), valid `STUDENT` JWT blocked on `/admin` (`-> /?error=forbidden`)
  - Cross-origin (`Origin` and `Sec-Fetch-Site: cross-site`) rejections (`403`) on all mutating admin/agency/tutor/student/notification/password endpoints
  - Adaptive auth input validation (`400` invalid mobile, `400` minor `PARENTAL_CONSENT` enforcement)
  - Lead submission checks JWT first (`401`)
  - Privacy endpoints reject unknown type (`404`) and unauthenticated access/erasure (`401`)
  - MCP endpoint (`ping -> 200`, `initialized -> 202`, invalid -> `400`)
  - Public `/data-rights` never leaks mock consent records
  - SEO inner pages emit unique canonicals without duplicated brand titles

*(Note: an initial run without `SMOKE_JWT_SECRET` and dummy provider env reported 140/143 because the 3 auth/RBAC validation checks fail closed with `503`/skip without those CI variables; re-running with the exact CI env passed `143/143`.)*

---

## 4. Live Playwright Functional Verification (Chromium)

- **11 public routes + `/tutors/tutor-priya`:** all returned `200`, `0` page errors, `0` unexpected console errors (expected `401`/`503` DB-less network messages ignored).
- **Internal link crawl:** `19` unique internal links checked -> **`0` broken** (`status < 400`).
- **Dark-mode toggle & reload persistence:** `afterToggle=dark`, `afterReload=dark`, `localStorage.gk_theme="dark"`.
- **`/auth` `LOGIN` mode UX:** `hasFullName=false`, `hasAge=false`, `hasConsentCheckbox=false`, `hasLegalLine=true`.
- **SEO metadata check across all public routes:** `seoFailures=[]` (`og:image`, `og:type="website"`, `og:site_name="GuruKhojo"`, `twitter:image`, `canonical` all present).
- **Focus ring computed style on `/` (`#hero-subject`):** single visible ring (`outline: 2px solid rgba(0,0,0,0)`, `boxShadow: rgba(184, 68, 0, 0.12) 0px 0px 0px 2.55679px`, `borderColor: rgb(191, 91, 32)`).

---

## 5. What Was NOT Tested Locally (Requires CI / Staging)

- Live MySQL 8 migration execution (`001`–`018`), idempotency, triggers, and `EXPLAIN` query plans (no local MySQL service; executed by GitHub Actions `mysql-integration`).
- Authenticated end-to-end DB write flows (OTP email delivery, tutor onboarding document upload + ClamAV scan, lead matching/accept/reject/reopen, complaints, agency roster creation, admin settings rollback).
- Cross-browser runs in Firefox and WebKit (only Chromium binary is installed locally).
- Native mobile iOS Safari / Android Chrome hardware testing.
