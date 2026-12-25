# Changelog

All notable changes to **GuruKhojo Web** are documented in this file.

## [Unreleased]

### Added
- Full Next.js 16 (App Router + TypeScript + Tailwind CSS v4) multi-role web application aligned with Blueprint v30 (`/` through `/admin/*`, `/agency/*`, `/staff`, `/tutor/*`, `/student`, `/auth`).
- **Hostinger MySQL 8.0 / MariaDB Edition**: 32-table schema (`001_initial_schema.sql`), reference seed (`002_seed_reference_data.sql`), settings/feedback/privacy tables (`003_settings_feedback.sql`), views, and triggers.
- **Deploy-time-only migration runner** (`scripts/migrate.mjs`) with advisory locking, SHA-256 checksum drift checks, `DELIMITER $$` + inline comment parsing, and `--dry-run`, `--status`, and `--seed` modes.
- Complete REST API surface under `/api/v1/*` including OTP auth, public search with Haversine distance & composite scoring, 3-stage Round-Robin lead engine, 8 cron-driven background jobs (`/api/v1/cron/run`), agency/staff/tutor/admin routes, and privacy/complaints endpoints.
- Legal, unregistered-brand, and grievance pages (`/privacy`, `/terms`, `/disclaimer`, `/acceptable-use`, `/intellectual-property`, `/contact`), essential storage notice, and hardened HTTP security headers.
- SEO & resilience: `robots.ts`, `sitemap.ts`, Open Graph & canonical metadata, custom `not-found.tsx`, `error.tsx`, and `global-error.tsx`.
- **UX & OSS Excellence**: Light/Dark theme toggle, anonymous side-by-side Tutor Shortlist & Compare drawer (up to 3 tutors, no login required), keyword search + multi-factor sorting + quick availability chips, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `ARCHITECTURE.md`, issue/PR templates, PR CI workflow, and Hostinger deployment/rollback runbook (`DEPLOYMENT_HOSTINGER.md`).
- Automated unit tests (`scripts/unit-test.mjs`) and live HTTP smoke test suite (`scripts/smoke-test.mjs`).

### Security
- Refused hardcoded `JWT_SECRET` fallback in `NODE_ENV=production`.
- Removed raw `err.message` exposure from production API responses.
- Dropped `'unsafe-eval'` from production `Content-Security-Policy`.
