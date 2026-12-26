# Playwright Live QA Suite Guide

This suite verifies both **staging (`https://qa.gurukhojo.com`)** and **live production (`https://gurukhojo.com`)** after every successful deployment — with zero automatic rollback, strict PII masking, and guaranteed cleanup.

## Environments & Safety Rules

| Environment | Branch | URL | Allowed Tests |
|---|---|---|---|
| **Staging** | `qa` | `https://qa.gurukhojo.com` | Full `READ` suite + approved `REVERSIBLE WRITE` suite (bio edit, busy slot add/delete, tutor availability toggle, agency tutor `direct_access` toggle). Every mutation logs a restore entry in `qa-results/ledger.json` before executing and restores even on crash. |
| **Production** | `main` | `https://gurukhojo.com` | **Strictly `READ`-only** (health, headers, RBAC/CSRF, public UX, authenticated read-only portals when `QA_PROD_*_JWT` secrets are configured). `staging-writes.spec.ts` and `cleanup.mjs` **hard-refuse** writes against `gurukhojo.com`. |

## Branch Triggers

- Push to `qa` → runs `Build & Deploy` (using `QA_MYSQL_*` secrets, never production `MYSQL_*`) → triggers **Staging QA** (`staging-qa`).
- Push to `main` → runs `Build & Deploy` (using `MYSQL_*` secrets) → triggers **Production Read-Only QA** (`production-read-only-qa`).
- Manual `workflow_dispatch` on `Post-Deploy Playwright QA` lets you run `staging`, `production`, or `both`.

**Never executed automatically (`BLOCKED`):** OTP send/verify (triggers SMS/email + rate limits + immutable audit logs), student lead submission, complaints, privacy grievance/access/erasure writes, logout of shared QA cookie sessions, tutor document uploads / submit-for-verification, agency staff creation / onboarding completion, staff redaction, admin approve/reassign/suspend/governance/blacklist/feedback resolve/settings save, and `/api/v1/cron/run`.

## Required GitHub Actions Secrets

Configure under **GitHub → Settings → Secrets and variables → Actions**:

| Secret | Used By | Purpose |
|---|---|---|
| `QA_STUDENT_JWT`, `QA_TUTOR_JWT`, `QA_AGENCY_ADMIN_JWT`, `QA_STAFF_JWT`, `QA_MAIN_ADMIN_JWT` | Staging | Dedicated QA account `gk_jwt` session cookies (from staging DB `sessions` rows) |
| `QA_PROD_STUDENT_JWT`, `QA_PROD_TUTOR_JWT`, `QA_PROD_AGENCY_ADMIN_JWT`, `QA_PROD_STAFF_JWT`, `QA_PROD_MAIN_ADMIN_JWT` | Production (optional) | Read-only QA session cookies for production portal inspection |
| `QA_ALERT_WEBHOOK_URL` | Optional | Slack/Discord-compatible webhook notified on failure (GitHub email alerts fire automatically on workflow failure) |

> **Important:** Because GuruKhojo enforces **server-side session validation** against MySQL `sessions`, do **not** run `POST /api/v1/auth/logout` with a shared CI QA cookie. Rotate QA cookies periodically and never commit them to git.

## Running Locally

```bash
# 1. Check that every App Router page has Playwright coverage
npm run test:e2e:coverage

# 2. Read-only run against production (never writes)
QA_BASE_URL=https://gurukhojo.com QA_ENV=production npm run test:e2e -- tests/e2e/rbac-and-api.spec.ts tests/e2e/public-read.spec.ts

# 3. Read-only run against staging
QA_BASE_URL=https://qa.gurukhojo.com QA_ENV=staging npm run test:e2e -- tests/e2e/rbac-and-api.spec.ts tests/e2e/public-read.spec.ts tests/e2e/portals-read.spec.ts

# 4. Approved reversible write run against staging (requires QA_TUTOR_JWT / QA_AGENCY_ADMIN_JWT)
QA_BASE_URL=https://qa.gurukhojo.com QA_ENV=staging QA_ALLOW_STAGING_WRITES=true npm run test:e2e -- tests/e2e/staging-writes.spec.ts --project=desktop

# 5. Always verify cleanup ledger
npm run test:e2e:cleanup
```

## How to Add a New Route or Test

1. Add the new page under `src/app/<path>/page.tsx`.
2. Add an entry to [route-inventory.json](../tests/e2e/route-inventory.json) with:
   - `route`: exact path matching the Next.js folder (e.g. `"/tutor/payouts"` or `"/tutors/[id]"`)
   - `role`: `PUBLIC` | `STUDENT` | `TUTOR` | `AGENCY_ADMIN` | `STAFF` | `MAIN_ADMIN`
   - `classification`: `READ` | `REVERSIBLE_WRITE` | `RISKY`
   - `specFile`: path to the spec file under `tests/e2e/`
3. In the spec file, include the marker tag `@route:<route>` in the test title (e.g. `test("Payouts loads cleanly @route:/tutor/payouts", ...)`).
4. Assert **real outcomes** (API status/body, DOM persistence across reload, `assertNoHorizontalOverflow(page)`, zero console/5xx errors) — never just clicks.
5. Run `npm run test:e2e:coverage`. Any route without a matching inventory entry **and** `@route:<route>` tag fails the CI quality gate as a coverage gap.
6. For any approved reversible write, call `recordLedgerEntry(...)` **before** sending the mutation, restore in `finally`, and call `markLedgerEntry(id, "RESTORED", ...)`.

## Verdict Definitions

Generated automatically in `qa-results/report.md` and attached to `$GITHUB_STEP_SUMMARY`:

- **`VERIFIED`** — Every inventory item `PASS`ed, `0` records left behind, `0` blocked/flaky/untested items.
- **`FAILED`** — Any `FAIL` test, any cleanup ledger entry `OPEN`/`FAILED`, or a coverage gap.
- **`INCOMPLETE`** — Zero failures, but at least one `FLAKY`, `BLOCKED`, or `NOT TESTED` item (including intentionally excluded `RISKY` items).

## PII Masking

- `qa-results/` is gitignored; CI artifacts expire after **14 days**.
- Playwright global auto-screenshots **and CI failure traces (`trace: "off"` when `CI` is set)** are disabled so unmasked cookies, DOM snapshots, and network bodies are never uploaded.
- Failure screenshots pass through `takeMaskedScreenshot()` masking `tel`/`email`/`password` inputs, `mailto:`/`tel:` links, `[data-pii]`, and `.font-mono` elements.
- `scrubPii()` redacts JWTs, 10-digit Indian phone numbers, emails, and 12-digit ID numbers from console logs, error notes, and `report.md`.
