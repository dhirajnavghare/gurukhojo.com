# GuruKhojo — Technical Debt Register

**Date:** 2026-12-27

| ID | Priority | Area | Description | Rationale / Mitigation |
|---|---|---|---|---|
| TD-01 | Low | PWA Manifest | Both `public/manifest.json` and `src/app/manifest.webmanifest` exist | Kept intentionally because `scripts/smoke-test.mjs` asserts `GET /manifest.json -> 200`. Consolidate only alongside a smoke-test update and external link check. |
| TD-02 | Low | Dark-Mode Hydration | `data-theme="dark"` is set in `AppShell.tsx` `useEffect`, causing a brief light frame on reload for dark-mode users | Deliberately avoids adding an inline `<script>` to keep CSP tight without script hashes/nonces. Future fix: adopt Next.js nonce-based CSP or `prefers-color-scheme` CSS defaults. |
| TD-03 | Low | Public Feedback Intake | `feedback_items` table and `/api/v1/admin/feedback` (`GET`/`PATCH`) exist, but there is no public `POST` feedback submission API/form | Out of scope for remediation; add rate-limited `POST /api/v1/feedback` + DPDP notice if public feedback intake is desired. |
| TD-04 | Info | Tutor Rating System (Blueprint §16.6) | Schema created in `database/mysql/migrations/013_tutor_ratings_schema.sql`; UI/API intentionally deferred | Controlled behind `reviews_ratings` feature flag; implement post-MVP once live demo conversions reach volume. |
| TD-05 | Info | Redis vs MySQL Cursor (Blueprint §17.2) | Round-Robin cursor & rate limiter use MySQL (`round_robin_cursors`) and bounded in-memory sliding-window maps instead of Redis | Hostinger Premium shared hosting lacks Redis. Revisit with Redis if scaling to multiple Node.js instances horizontally. |
| TD-06 | Info | MySQL vs Postgres Spatial (Blueprint §17.6) | Uses Haversine formula + B-tree indexes instead of PostgreSQL `earthdistance` GiST index | Production hosting runs MySQL 8; add MySQL `SPATIAL INDEX` on `POINT` column only if city area counts grow into tens of thousands. |
| TD-07 | Low | Local Tooling Gaps | Firefox, WebKit, Lighthouse CLI, local MySQL 8, Semgrep, Gitleaks, Trivy, Syft, OSV-Scanner, Checkov, and ZAP are not installed locally | Covered partially by GitHub Actions CI (`mysql-integration`, `codeql`, `security.yml`). Add local Docker MySQL compose recipe for developer convenience if desired. |
| TD-08 | Low | `tsc` Lint Alias | `npm run lint` runs `tsc --noEmit` rather than ESLint | Zero TypeScript errors enforced; consider adding ESLint 9 flat config + `eslint-plugin-jsx-a11y` in CI to catch JSX a11y rules statically. |
| TD-09 | Low | `@types/nodemailer` | Retained in `devDependencies` | Verified `nodemailer@11.4.0` ships `types: undefined`; keep until upstream bundles TypeScript declarations. |
| TD-10 | Medium | Working Tree Consolidation | Branch `test` currently carries 119 uncommitted modified/untracked files across security/PQC, licensing, remediation, and reports | Split into logical commits (license, security/PQC, remediation + `018_perf_indexes`, docs) before merging into `qa`. |
