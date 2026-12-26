# Changelog

All notable changes to **GuruKhojo Web** are documented in this file.

## [Unreleased]

### Added
- Full Next.js 16 (App Router + TypeScript + Tailwind CSS v4) multi-role web application aligned with Blueprint v30 (`/` through `/admin/*`, `/agency/*`, `/staff`, `/tutor/*`, `/student`, `/auth`, `/about`).
- **Hostinger MySQL 8.0 / MariaDB Edition**: 42-table schema across migrations `001` and `003`–`015` (2 views, 9 triggers), one-time production reference seed (`scripts/seed-reference.mjs`), and optional initial admin bootstrap (`scripts/bootstrap-admin.mjs`).
- **Deploy-time-only migration runner** (`scripts/migrate.mjs`) with advisory locking, SHA-256 checksum drift checks, `DELIMITER $$` + hardened comment lexing, `--dry-run`, `--status --strict`, `--seed`, and live schema verification (`scripts/schema-verify.mjs`).
- Complete REST API surface under `/api/v1/*` including adaptive Email/SMS/Password auth, public search with Haversine distance & composite scoring, 3-stage Round-Robin lead engine, 13 cron-driven background jobs (`/api/v1/cron/run`), agency/staff/tutor/admin routes, MCP endpoint (`/api/mcp`), and privacy/complaints endpoints.
- Real pixel-burning redaction canvas for JPEG/PNG uploads (plus PDF/external upload workflow) on `/staff`.
- Legal, unregistered-brand, and grievance pages (`/privacy`, `/terms`, `/disclaimer`, `/acceptable-use`, `/intellectual-property`, `/contact`, `/data-rights`), essential storage notice, and hardened HTTP security headers.
- SEO & agent discovery: `robots.ts` (Content-Signal), `sitemap.ts`, `llms.txt`, `/.well-known/mcp/server-card.json`, Markdown content negotiation, Open Graph & canonical metadata, custom `not-found.tsx`, `error.tsx`, and `global-error.tsx`.
- **UX & OSS Excellence**: Light/Dark theme toggle with WCAG AA contrast tuning, anonymous side-by-side Tutor Shortlist & Compare drawer (up to 3 tutors, snapshot-persisted in browser), keyword search + multi-factor sorting + availability toggle, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `ARCHITECTURE.md`, issue/PR templates, PR CI workflow (MySQL 8.0 + MariaDB 10.6), and Hostinger deployment/rollback runbook (`DEPLOYMENT_HOSTINGER.md`).
- Automated unit, config-matrix, migration-safety, and security-audit tests (`npm run test:unit`), live HTTP smoke test suite (`npm run test:smoke`), and Playwright E2E suite (`npm run test:e2e`).

### Changed
- Changed repository software license going forward from The Unlicense to **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** (`LICENSE`, `package.json`, `README.md`, `CONTRIBUTING.md`, `/intellectual-property`, and AGPL-3.0 §13 source links). Previously published commits remain subject to the license in force when published.

### Security
- Refused hardcoded `JWT_SECRET` fallback in `NODE_ENV=production`.
- Removed raw `err.message` exposure from production API responses.
- Dropped `'unsafe-eval'` from production `Content-Security-Policy`.
