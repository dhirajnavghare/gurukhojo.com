# GuruKhojo — Security Testing Strategy & CI/CD Gates

**Last Updated:** 2026-12-27

## 1. Automated CI/CD Security Controls
| Control / Tool | Workflow / Command | Runs On | Blocks Merge/Deploy? | Local Run Status |
|---|---|---|---|---|
| **TypeScript Strict Check** | `npm run typecheck` | PR / Push (`ci.yml`, `deploy.yml`) | Yes | **PASS (0 errors)** |
| **Unit, OWASP, Migration & PQC Tests** | `npm run test:unit` (52 tests incl. `crypto-pqc-security.test.mts`) | PR / Push (`ci.yml`) | Yes | **PASS (52/52)** |
| **Live Smoke / RBAC / CSRF / Headers** | `npm run test:smoke` (143 checks; `EXPECT_NO_DB=true` on DB-less `verify`, full DB mode on `mysql-integration`) | PR / Push (`ci.yml`) | Yes | **PASS (143/143 DB-less)** |
| **E2E Route Coverage + Playwright QA** | `npm run test:e2e:coverage` + `post-deploy-qa.yml` | PR (`ci.yml`) & Post-Deploy (`qa`/`main`) | Yes | Coverage check passed; `/auth` verified locally |
| **npm Audit (Moderate+)** | `npm audit --audit-level=moderate` | `security.yml` (PR/Push/Weekly) | Yes | **PASS (0 vulns, `--audit-level=low`)** |
| **CycloneDX SBOM Drift Check** | `node scripts/generate-sbom.mjs --check` | `security.yml` | Yes | **PASS (133 components)** |
| **CodeQL SAST (`js/ts` + `actions`)** | `.github/workflows/codeql.yml` | PR / Push / Weekly | GitHub Security Tab | Configured (runs on GitHub) |
| **Gitleaks Secret Scan** | `.github/workflows/security.yml` (`secret-scan`) | PR / Push / Weekly | Yes | Configured (CLI not installed locally) |
| **Semgrep SAST (`owasp-top-ten`, `ts`, `node`, `actions`)** | `.github/workflows/security.yml` (`sast-semgrep`) | PR / Push / Weekly | Yes | Configured (CLI not installed locally) |
| **Trivy FS Scan (`CRITICAL,HIGH`)** | `.github/workflows/security.yml` (`trivy-fs-scan`) | PR / Push / Weekly | Yes | Configured (CLI not installed locally) |
| **OSV-Scanner Lockfile Audit** | `.github/workflows/security.yml` (`osv-scanner`) | PR / Push / Weekly | Yes | Configured (CLI not installed locally) |
| **Actionlint Workflow Lint** | `.github/workflows/security.yml` (`workflow-lint`) | PR / Push / Weekly | Yes | Configured (CLI not installed locally) |
| **Dependabot (`npm` + `github-actions`)** | `.github/dependabot.yml` | Weekly (Mon 03:00/03:30 IST → `qa`) | PR Review | Configured |
| **OWASP ZAP DAST (Staging)** | Run manually/authorized against `https://qa.gurukhojo.com` | Pre-release / Periodic | Manual Gate | **NOT RUN** (no ZAP binary locally; never run against prod) |

> **Honesty Note:** Tools not installed on this local machine (`semgrep`, `gitleaks`, `trivy`, `syft`, `osv-scanner`, `checkov`, `zap-baseline.py`) were **not** executed locally. `SBOM.json` was generated directly via `scripts/generate-sbom.mjs` (zero external deps, deterministic CycloneDX 1.5). No `Dockerfile`/IaC exists in this repository (Hostinger shared hosting), so container/Checkov scans are not applicable until containerized.

## 2. Authorized Staging DAST (OWASP ZAP Baseline)
Run **strictly against staging** (`https://qa.gurukhojo.com`) — never against production:
```bash
docker run --rm -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py \
  -t https://qa.gurukhojo.com -r zap-staging-report.html
```

## 3. Adding Security Regression Tests
- Add pure cryptographic, rate-limit, and static regression checks to `scripts/crypto-pqc-security.test.mts` or `scripts/security-audit.test.mts`.
- Add HTTP auth/CSRF/RBAC checks to `scripts/smoke-test.mjs` and Playwright role checks under `tests/e2e/`.
- Whenever dependencies change (`package-lock.json`), regenerate `SBOM.json` with `npm run sbom:generate`.
