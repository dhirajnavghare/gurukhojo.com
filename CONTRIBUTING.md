# Contributing to GuruKhojo

Thank you for helping improve **GuruKhojo** — an open-source, privacy-first local tutor discovery platform.

## Core Principles (Please Preserve)
1. **No pay-to-play / coin-lock patterns:** Search stays anonymous and free; lead routing remains exclusive (1 tutor at a time via `uq_lead_single_assigned`).
2. **Privacy by design:** Never expose `latitude`/`longitude` in public APIs, never expose student contact details before lead acceptance, and never log raw government ID digits.
3. **Deploy-time migrations only:** Never run DDL inside Next.js API routes or app startup. Add new numbered SQL files under `database/mysql/migrations/`.
4. **Honest UX:** Never add fabricated reviews, fake stats, or unverified legal/certification claims.

## Local Development Setup
```bash
git clone https://github.com/dhirajnavghare/gurukhojo.com.git
cd gurukhojo.com
cp .env.example .env.local
npm ci
npm run dev
```

Without MySQL environment variables configured, set `NEXT_PUBLIC_USE_MOCK_FALLBACK=true` in `.env.local` for local UI previews (keep `false` in staging & production so unconfigured backends fail closed with `503`).

## Before Opening a Pull Request
Requires Node.js `>=22.18` for native `.mts` unit tests. Run the full quality gate locally:
```bash
npm run quality-gate
```

For API/page changes, also run the smoke test against a running server:
```bash
BASE_URL=http://localhost:3000 npm run test:smoke
```

## Database Migrations
- Never edit an already-applied migration file (checksum drift protection in `scripts/migrate.mjs` will block deployment).
- Always create a new sequential file, e.g. `database/mysql/migrations/016_your_change.sql`.
- Test statement parsing with `npm run db:migrate:dry`.

## Commit & PR Guidelines
- Keep PRs focused and small.
- Describe *what* changed, *why*, and how you verified it.
- Include screenshots for UI changes (both desktop/mobile and light/dark mode if applicable).
- By submitting a pull request, you agree that your contribution is licensed under the repository's GNU AGPL-3.0-only license (`LICENSE`).
