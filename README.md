# GuruKhojo

Open-source, **privacy-first local tutor discovery platform** built with **Next.js 16 (App Router + TypeScript + Tailwind CSS v4)** and **MySQL 8.0 / MariaDB** — designed to run smoothly on **Hostinger Premium Web Hosting** without VPS, Docker, or root access.

## Why GuruKhojo Is Different

| Pain Point in Existing Marketplaces | How GuruKhojo Solves It |
|---|---|
| **Pay-to-play / coin paywalls** & recycled leads sent to dozens of tutors (UrbanPro) | Exclusive **1-at-a-time atomic Round-Robin** assignment (`uq_lead_single_assigned`), 24h duplicate-lead protection, and zero coin locks |
| **Scraped profiles & upfront pass fees** (Superprof) | Opt-in consent-logged onboarding (`consent_logs`), **100% anonymous browsing**, and zero upfront student fees |
| **Opaque automated bans & spam penalties** (Preply) | Published composite score formula (`40% Response · 30% Acceptance · 15% Distance · 15% Completeness`), explicit blacklist, and immutable `audit_logs` |

## Key Features
- **Anonymous Public Search** (`/search`) with 4-tier subject hierarchy filter, keyword search, sorting, `Available Only` toggle, and **anonymous side-by-side Tutor Compare** (shortlist up to 3 tutors in `localStorage` — no login needed).
- **Light / Dark Mode** with warm accessible palettes and skip-to-content keyboard navigation.
- **Privacy by Design**: coordinates (`lat`/`lng`) never leave the server; student contact details stay hidden until a tutor formally accepts; OTPs hashed with HMAC-SHA-256 (per-record salt + server secret); minor (`<18`) parental OTP consent flow.
- **Complete Role Workspaces**: Public/Student, Tutor (4-step wizard, busy schedule, locked-field update requests), Agency (single-city roster, `direct_access` flag), Staff (interactive HTML5 canvas manual redaction queue), and Main Admin (KPI dashboard, verification, governance, settings, feedback, audit logs).
- **Deploy-Time-Only Migrations** (`scripts/migrate.mjs`) with advisory locking, SHA-256 checksum drift checks, and `DELIMITER $$` trigger support.
- **Full Legal & Compliance Pages**: `/privacy`, `/terms`, `/disclaimer`, `/acceptable-use`, `/intellectual-property`, `/data-rights`, `/contact`.

## Quick Start

```bash
cp .env.example .env.local
npm ci
npm run dev
```

Open `http://localhost:3000`. Without `MYSQL_*` configured, local preview data is opt-in via `NEXT_PUBLIC_USE_MOCK_FALLBACK=true` (keep `false` in production so unconfigured backends fail closed).

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle |
| `npm run start` | Start production server |
| `npm run typecheck` / `npm run lint` | TypeScript strict validation |
| `npm run test:unit` | Run unit & hygiene tests (`node:test`, Node `>=22.18` for `.mts`) |
| `npm run quality-gate` | Full pre-PR audit: npm audit, typecheck, lint, unit tests, E2E coverage, SQL dry-runs, build |
| `npm run test:smoke` | Run the live HTTP smoke, auth, RBAC, CSRF, and security-header suite |
| `npm run db:migrate:dry` | Parse & validate SQL migrations without connecting |
| `npm run db:migrate:status` | Check applied vs pending migrations |
| `npm run db:migrate` | Apply pending schema migrations (**deploy-time only**) |
| `npm run db:seed` | Apply optional reference seed data |

## Documentation
- [ARCHITECTURE.md](ARCHITECTURE.md) — system & lead-lifecycle diagrams, key invariants
- [DEPLOYMENT_HOSTINGER.md](DEPLOYMENT_HOSTINGER.md) — Hostinger Premium deployment, cron, backup & rollback runbook
- [CONTRIBUTING.md](CONTRIBUTING.md) — contribution guidelines
- [SECURITY.md](SECURITY.md) — private vulnerability reporting policy
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — community guidelines
- [CHANGELOG.md](CHANGELOG.md) — release & change history

## Roadmap
- Optional S3-compatible private document storage & OCR masking worker plugin
- Internationalization (English / Hindi / Marathi)
- Exportable tutor comparison cards and accessibility audits (Playwright + axe)

## License & Brand Note
Source code is licensed under [LICENSE](LICENSE) (GNU Affero General Public License v3.0, SPDX: `AGPL-3.0-only`). Hosted modified deployments must provide users access to the corresponding source code per AGPL-3.0 §13. The "GuruKhojo" name, logo, and user data are excluded from the software license; "GuruKhojo" is operated as an unregistered brand by an independent individual in Maharashtra, India, and no registered trademark (`®`) claim is made. See `/intellectual-property` for third-party software, font, and dataset attributions (including `MIT`, `MIT-0`, `ISC`, `CC-BY-4.0`, and `SIL OFL 1.1`).
