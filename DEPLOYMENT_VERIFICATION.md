# GuruKhojo — Deployment Verification Checklist

**Date:** 2026-12-27  
**Target Environments:** Staging (`https://qa.gurukhojo.com`, branch `qa`) → Production (`https://gurukhojo.com`, branch `main`)  
**Note:** No remote commit, push, or live Hostinger deployment was executed during this local remediation session.

---

## 1. Pre-Deployment Verification (Completed Locally)

- [x] `npm audit --audit-level=low` → `found 0 vulnerabilities`
- [x] `npm run sbom:check` → `133 components, lockSha256=04dde8a1e858`
- [x] `npm run typecheck && npm run lint` → `0` errors
- [x] `npm run test:unit` → `60 / 60 passed`
- [x] `npm run test:e2e:coverage` → `28 / 28 routes covered`
- [x] `npm run db:migrate:dry` → `17` ordered SQL files (`001`, `003`–`018`)
- [x] `npm run db:verify:static` → `v018: 42 tables, 2 views, 10 triggers`, zero destructive SQL, zero drift
- [x] `npm run db:seed:dry` → `reference_data_v1` (22 statements, idempotent, zero fake data)
- [x] `npm run build` → Turbopack build succeeded (`729ms`), `94/94` static pages, `0` warnings
- [x] `npm run test:smoke` (CI-exact env, `EXPECT_NO_DB=true`) → **`ALL 143 LIVE CHECKS PASSED.`**

---

## 2. Database Migration & Backup Sequence (Run During CI / Deploy)

Deployment script (`package.json` `build` / `deploy`) runs:
1. `node scripts/migrate.mjs --if-configured` — applies pending `017_security_hardening.sql` (if not yet applied) and **`018_perf_indexes.sql`** (12 strictly additive indexes).
2. `node scripts/schema-verify.mjs --if-configured` — verifies live `information_schema` matches `v018` (`42` tables, `2` views, `10` triggers).
3. `node scripts/seed-reference.mjs --if-configured` — idempotent reference data only (no demo tutors or fake users).
4. `node scripts/bootstrap-admin.mjs --if-configured` — skips if `BOOTSTRAP_ADMIN_*` unset.
5. `next build` — compiles Next.js 16 production bundle.

**Hostinger Node Runtime Note:** `next.config.ts` enables `turbopackPluginRuntimeStrategy: "workerThreads"` automatically when Node `< 24.13.1` or when `HOSTINGER_TURBOPACK_WORKER_THREADS=true` is set, preserving Hostinger sandbox compatibility while silencing warnings on Node `26+`.

---

## 3. Post-Deployment Verification Steps (Execute After Promoting to `qa` / `main`)

- [ ] Confirm `GET https://qa.gurukhojo.com/api/health` and `GET https://qa.gurukhojo.com/api/v1/ready` return `200`.
- [ ] Confirm `schema_migrations` includes `018_perf_indexes.sql` and `db:verify` reports zero drift.
- [ ] Confirm `og:image`, `og:type`, `twitter:image`, and `canonical` render on `/`, `/search`, `/about`, `/contact`, and a live `/tutors/<id>`.
- [ ] Verify `POST /api/v1/cron/run` succeeds via Hostinger Cron with `Authorization: Bearer <CRON_SECRET>`.
- [ ] Verify `.github/workflows/post-deploy-qa.yml` Playwright suite passes on staging before opening `qa` → `main` PR.
- [ ] Confirm `git push` triggers `main` only via `qa` PR (`enforce-main-source.yml`).
- [ ] Verify daily encrypted DB backups (`scripts/backup.sh` + `scripts/crypto-backup.mjs`) run cleanly with fail-closed passphrase configured.
