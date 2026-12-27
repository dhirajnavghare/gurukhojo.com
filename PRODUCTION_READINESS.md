# GuruKhojo — Production Readiness Checklist

**Date:** 2026-12-27  
**Branch:** `test` (uncommitted working tree — must be reviewed, committed, promoted via `qa` → `main`)  
**Verdict:** **READY FOR `qa` STAGING PROMOTION** *(after committing changes and verifying live MySQL `018` migration + Playwright E2E write specs on `qa.gurukhojo.com`)*

---

## 1. Automated Gate Matrix

| Gate | Command / Evidence | Result | Status |
|---|---|---|---|
| Dependency vulnerability scan (low+) | `npm audit --audit-level=low` | `found 0 vulnerabilities` | PASS |
| SBOM integrity | `npm run sbom:check` | `133 components, lockSha256=04dde8a1e858` | PASS |
| TypeScript & lint | `npm run typecheck && npm run lint` | `0` errors | PASS |
| Unit / Security / PQC / Remediation tests | `npm run test:unit` | `60 / 60 passed` (`830ms`) | PASS |
| Playwright route coverage | `npm run test:e2e:coverage` | `28 / 28 routes covered` | PASS |
| Migration sequence dry run | `npm run db:migrate:dry` | `17 migrations` (`001`, `003`–`018`) | PASS |
| Static schema verification | `npm run db:verify:static` | `v018: 42 tables, 2 views, 10 triggers` — zero drift / destructive SQL | PASS |
| Reference seed dry run | `npm run db:seed:dry` | `reference_data_v1 (22 statements)` | PASS |
| Production build (Turbopack) | `npm run build` | `94/94 static pages`, `0` errors, `0` warnings | PASS |
| Live smoke suite (CI-exact env) | `npm run test:smoke` (`EXPECT_NO_DB=true`) | **`ALL 143 LIVE CHECKS PASSED.`** | PASS |
| Live Playwright Chromium audit | 11 public routes + `/tutors/[id]` + 5×6 viewports | `0` SEO failures, `0` a11y flags, `0` overflows, `0` broken links, `0` page errors | PASS |
| License & legal compliance | `unit-test.mjs` (`AGPL-3.0-only`, `®`/`™`, §13) | PASS | PASS |
| Live MySQL 8 integration (`001`–`018`) | GitHub Actions `mysql-integration` | **Not run locally** (no local MySQL) | PENDING CI |
| Cross-browser (Firefox / WebKit) & Lighthouse | Not installed locally | **Not run locally** | PENDING |
| Production deploy & live cron | Hostinger hPanel / GitHub Actions | **Not triggered** | PENDING |

---

## 2. Security & PQC Readiness Preserved

- All prior security/PQC work remains intact (`src/lib/server/crypto-agility.ts`, `GKE2`/`GKB2`/`GKPQ`, `X25519+ML-KEM-768`, `Ed25519+ML-DSA-65`, `SLH-DSA-SHA2-128s`, `scrypt N=32768`, opt-in `Argon2id`, `scripts/crypto-backup.mjs`, `nodemailer@11.4.0`, `.github/workflows/security.yml`, `.github/dependabot.yml`).
- Fail-closed behavior verified: no mock fallback in production (`NEXT_PUBLIC_USE_MOCK_FALLBACK=false`), unconfigured DB returns `503` instead of fake data.
- `next.config.ts` security headers intact (CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, COOP, CORP, HSTS in prod, `Permissions-Policy`, `poweredByHeader: false`).

---

## 3. External Actions Required Before Production (`main`)

1. Review `git diff` / `git status` on branch `test` (119 paths covering license, security/PQC, remediation, and the 10 reports), commit, and open PR into `qa` (respecting `enforce-main-source.yml` so `main` only accepts PRs from `qa`).
2. Confirm GitHub Actions `verify`, `mysql-integration`, `security`, and `CodeQL` pass on the PR (verifying `018_perf_indexes.sql` against real MySQL 8.0 and checking `EXPLAIN` plans).
3. Configure/verify Hostinger environment secrets (`JWT_SECRET`, `CRON_SECRET`, `BACKUP_ENCRYPTION_KEY`, `STORAGE_ENC_KEY`/keyring, `SMTP_*`, optional `MSG91_*`, `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_OPERATOR_NAME`, `NEXT_PUBLIC_OPERATOR_CITY`, `APP_ENV=production` / `staging`).
4. Verify Hostinger Cron Job calls `POST https://gurukhojo.com/api/v1/cron/run` with `Authorization: Bearer <CRON_SECRET>`.
5. Verify automated encrypted DB backups (`scripts/backup.sh` + `scripts/crypto-backup.mjs`) run on schedule to separate off-site encrypted storage (Blueprint §16.5) and perform a quarterly restore drill.
6. Run `qa.gurukhojo.com` post-deploy Playwright E2E suite (including `staging-writes.spec.ts`) and Lighthouse audit before promoting `qa` → `main`.
