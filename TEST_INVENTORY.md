# Test Inventory & Coverage Status

Honest tracking of automated test coverage across GuruKhojo.

## Executed Automated Suites

| Suite | File | Scope | Command |
|---|---|---|---|
| **Unit, Logic & Hygiene** | `scripts/unit-test.mjs` | GSTIN regex, composite score + `0.5×` penalty + `null` distance, Aadhaar digit redaction, UUID v7 format & uniqueness, filename traversal sanitizer, HS256 JWT sign/verify/expiry/tamper, SQL comment stripper, config/regression/OSS hygiene | `npm run test:unit` |
| **Coverage Run** | `scripts/unit-test.mjs` | Node built-in `--experimental-test-coverage` | `npm run test:coverage` |
| **Full Live API / Route / Security Suite** | `scripts/smoke-test.mjs` | 29 UI/SEO routes (`200`), production CSP & security headers (no `unsafe-eval`, no `X-Powered-By`), custom `404`, public search integrity & XSS safety, 17 unauthenticated RBAC `401` checks, `cron` `401`, 4 cross-origin CSRF `403` checks, OTP/minor/DPDP consent validation | `npm run test:smoke` |
| **Deploy-Time Migration Parser** | `scripts/migrate.mjs` | Validates `DELIMITER $$`, inline `--` comments, statement counts, SHA-256 checksums | `npm run db:migrate:dry` |
| **Live MySQL 8.0 CI Job** | `.github/workflows/ci.yml` | Boots `mysql:8.0`, runs `db:migrate`, `db:seed`, `db:migrate:status`, verifies `"db":"connected"` & smoke suite | Runs automatically in GitHub Actions |
| **Dependency Security Audit** | npm | Checks production + dev lockfile for high/critical CVEs | `npm audit --audit-level=high` |
| **Type Safety** | TypeScript `strict: true` | All `.ts`/`.tsx` files | `npm run typecheck` / `npm run lint` |

## Build-Blocking Quality Gate
```bash
npm run quality-gate
```
Runs `npm audit` → `typecheck` → `lint` → `test:unit` → `db:migrate:dry` → `build`. Fails immediately if any step fails.

## Explicitly Untested Locally (Documented Gaps)
- **Live MySQL CRUD / Transaction Concurrency Tests**: No MySQL/MariaDB server runs inside this local workspace; transactional queries (`matchLead`, `acceptLeadAtomic`, `trg_tsa_before_insert`, append-only triggers) are scheduled to run in the GitHub Actions `mysql-integration` job.
- **Browser Visual / Screenshot & Axe E2E Tests**: Chrome remote debugging (`DevToolsActivePort`) was unavailable here, and Playwright browser binaries are not installed. Enable Chrome remote debugging or add Playwright + `@axe-core/playwright` in CI for automated visual contrast & responsive screenshot assertions.
- **External Service E2E**: MSG91 live SMS delivery, private S3 upload/download, and ClamAV TCP daemon scanning require live credentials/services.
