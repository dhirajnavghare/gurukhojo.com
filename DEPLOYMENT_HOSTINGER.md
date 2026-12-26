# Hostinger Premium Web Hosting — Deployment & Rollback Runbook

Target: **Hostinger Premium Web Hosting** (managed Node.js Web App + MySQL 8.0 / MariaDB).  
No VPS, Docker, root access, or systemd services required.

---

## 1. Required Node.js Version
- **Recommended:** Node.js **22 LTS** (`>=22.18.0` required for `npm run test:unit` native TypeScript test execution; runtime floor `>=20.9.0` declared in `package.json` `engines.node`).
- Hostinger supports Node.js 20/22/24 in hPanel; select **22** (or **20** if 22 is unavailable for runtime only — tests/CI require **22.18+**).

## 2. Repository & Branch Configuration
- Connect your GitHub/GitLab repository in **hPanel → Websites → Add Website → Web App (Node.js)**.
- Production branch: `main`.
- Ensure `.env`, `.env.local`, and secrets are **never** committed (`.gitignore` already excludes them).
- Keep `package-lock.json` committed for reproducible `npm ci` installs.

## 3. Build Command
```bash
npm ci && npm run db:migrate && npm run build
```
*(Strict rule: database migrations run **only during deployment**, never on app startup or inside request handlers.)*

If Hostinger does not allow outbound/local DB connectivity during the build step, run `npm run db:migrate` from GitHub Actions (`.github/workflows/deploy.yml`) or Hostinger SSH immediately before switching live traffic, and set the build command to `npm run build`.

## 4. Application Startup Command
```bash
npm start
```
Next.js automatically listens on Hostinger's assigned `$PORT`.

## 5. Required Environment Variables (Set in hPanel)
| Variable | Required | Example / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `APP_ENV` / `NEXT_PUBLIC_APP_ENV` | Yes | `production` on `main`, `staging` on `qa` |
| `NEXT_PUBLIC_SITE_URL` | Yes | `https://gurukhojo.com` (`https://qa.gurukhojo.com` on staging) |
| `NEXT_PUBLIC_API_URL` | Yes | `/api/v1` |
| `NEXT_PUBLIC_USE_MOCK_FALLBACK` | Yes | **`false`** in production (never show sample data to real users!) |
| `MYSQL_HOST` | Yes | From hPanel → Databases → Management (usually `localhost` or hostinger remote host) |
| `MYSQL_PORT` | Yes | `3306` |
| `MYSQL_USER` | Yes | Hostinger DB user |
| `MYSQL_PASSWORD` | Yes | Strong generated password |
| `MYSQL_DATABASE` | Yes | Hostinger DB name |
| `MYSQL_SSL` | Optional | `true` / `false` if remote MySQL requires TLS |
| `MYSQL_POOL_LIMIT` | Recommended | `5` (conservative for shared hosting limits) |
| `JWT_SECRET` | Yes | Random 64-hex secret (`openssl rand -hex 32`, min 32 chars) — app **throws / returns 503** in prod if missing or `<32` chars |
| `HASH_SECRET` | Optional | Separate random secret for keyed HMAC hashes (defaults to `JWT_SECRET` when omitted) |
| `CRON_SECRET` | Yes | Random 64-hex secret (`openssl rand -hex 32`) |
| `BUILD_SHA` | Optional | Commit SHA surfaced by `/api/v1/ready` for post-deploy checks |
| `RUN_MIGRATIONS_ON_BUILD` | Optional | Set `false` if migrations run strictly outside Hostinger's build hook |
| `RUN_SEED_ON_BUILD` | Optional | Set `false` if reference seeding runs strictly outside Hostinger's build hook |
| `ALLOW_DESTRUCTIVE_MIGRATION` | Optional | Keep `false` unless running an explicitly approved destructive migration |
| `TRUSTED_PROXY_HOPS` | Optional | Proxy hops from right of `X-Forwarded-For` when `x-real-ip`/`cf-connecting-ip` are absent (default `1`) |
| `DOC_ENCRYPTION_KEY` | Recommended | Random 64-hex key for AES-256-GCM at-rest encryption of private uploaded documents |
| `PRIVATE_UPLOAD_DIR` | Optional | Local private upload path outside `public_html` (default `.private-uploads/`) |
| `BACKUP_DIR` / `BACKUP_PASSPHRASE` | Recommended | Used by `scripts/backup.sh` (keep `BACKUP_DIR` outside `public_html`) |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Yes | Monitored support/grievance email shown on `/contact` |
| `NEXT_PUBLIC_CONTACT_PHONE` | Optional | Optional public phone shown in `/contact` and JSON-LD |
| `NEXT_PUBLIC_SOCIAL_LINKS` | Optional | Comma-separated `https://` profile URLs emitted in JSON-LD `sameAs` |
| `NEXT_PUBLIC_OPERATOR_NAME` | Yes | Real individual operator name shown on `/contact` |
| `NEXT_PUBLIC_OPERATOR_CITY` | Yes | City/State shown on `/contact` (e.g. `Nagpur, Maharashtra, India`) |
| `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_MOBILE` | Optional | Auto-creates/promotes your initial `MAIN_ADMIN` on deploy when none exists yet (permanent no-op afterward; zero manual SQL) |
| `BOOTSTRAP_ADMIN_NAME` | Optional | Display name for initial `MAIN_ADMIN` (falls back to `NEXT_PUBLIC_OPERATOR_NAME`, then `Main Admin`) |
| `SMTP_HOST` / `SMTP_PORT` | Optional | Hostinger Email SMTP: `smtp.hostinger.com` / `465` (SSL) or `587` (TLS) |
| `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM` | Optional | Hostinger Email mailbox credentials (5s timeout; skipped `[EMAIL:SKIPPED]` when omitted) |
| `MSG91_AUTH_KEY` / `MSG91_TEMPLATE_ID_*` | Optional | Real OTP/SMS delivery (`OTP`, `LEAD`, `VERIFICATION`, `ALERT`, `SYSTEM`; 5s timeout; skipped `[SMS:SKIPPED]` when omitted; auth fails closed `503` if both email & SMS are unset) |
| `AWS_REGION` / `S3_BUCKET_STAGING` / `S3_BUCKET_PERMANENT` | Optional | Reserved for future private S3 document uploads |
| `CLAMAV_HOST` / `CLAMAV_PORT` | Optional | External ClamAV scanner (skipped cleanly when omitted) |

## 6. Database Setup & Scheduled Cron Jobs
1. Create a MySQL database and user in **hPanel → Databases → Management**.
2. Confirm the server datacenter region in hPanel and update `src/app/privacy/page.tsx` accordingly.
3. Run deploy-time migrations:
   ```bash
   npm run db:migrate:dry      # validate SQL syntax & statement counts
   npm run db:migrate          # apply schema + triggers (advisory locked)
   npm run db:migrate:status   # confirm zero pending files
   ```
   *(Reference-only cities, areas, and 4-tier subject hierarchy are seeded automatically **once** per DB during `npm run build` / deploy via `npm run db:seed`, tracked in `schema_seeds` so deleted rows stay deleted and manual entries are never duplicated. Set `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_MOBILE` in hPanel to auto-create your initial `MAIN_ADMIN` with zero manual SQL. `npm run db:seed:demo` is strictly for local/CI only.)*
4. **Background Jobs (Replacing Apalis without VPS):**  
   In **hPanel → Advanced → Cron Jobs**, schedule a request to:
   ```bash
   curl -fsS -X POST https://gurukhojo.com/api/v1/cron/run \
     -H "Authorization: Bearer YOUR_CRON_SECRET" \
     -H "Content-Type: application/json" \
     -d '{"job":"all"}'
   ```
   Recommended cadence: every **5–15 minutes** (stay lightweight for shared hosting CPU limits), and daily midnight IST (`00:05`) for `daily_lead_count_reset`.

## 7. Domain & SSL Configuration
1. Attach `gurukhojo.com` (and `www` redirect → apex) in hPanel.
2. Enable Hostinger's free managed **SSL certificate** and **Force HTTPS**.
3. Security headers (`HSTS`, `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`) are already sent via `next.config.ts`.

## 8. Backup & Recovery Procedure (§16.5)

> **Hostinger shared-hosting note:** Hostinger Premium provides automated hPanel backups, not MySQL binary-log incremental backups or automatic cross-region S3 replication. Use [scripts/backup.sh](./scripts/backup.sh) alongside hPanel backups and periodically copy encrypted archives to separate off-host cloud storage (e.g., AWS S3 / Backblaze B2).

| Backup Type | Blueprint Target | Hostinger Cron Command | Retention |
|---|---|---|---|
| DB Snapshot (every 6h) | 6h incremental, 7d hot | `bash /path/to/scripts/backup.sh incremental` | 7 days |
| Full DB + `.private-uploads/` | Daily full + docs, 30d archive | `bash /path/to/scripts/backup.sh daily` | 30 days |

1. Enable Hostinger's automatic backups in hPanel.
2. Set `BACKUP_DIR="$HOME/backups/gurukhojo"` (outside `public_html`), `PRIVATE_UPLOAD_DIR` matching your running app, optional `MYSQL_SSL=true`, and a strong `BACKUP_PASSPHRASE` (enables AES-256-CBC PBKDF2 encryption). Each dump writes atomically with a `.sha256` sidecar checksum and avoids exposing passwords via `MYSQL_PWD`.
3. Source your `.env` in hPanel Cron Jobs:
   ```bash
   set -a && source ~/domains/gurukhojo.com/hbuilds/config/.env && set +a && bash ~/domains/gurukhojo.com/hbuilds/last-source/scripts/backup.sh daily
   ```
4. Sync `$HOME/backups/gurukhojo` daily to a **separate encrypted off-host location** so host-level failures cannot destroy backups alongside production.
5. Before every major schema migration, run `bash scripts/backup.sh daily` manually (or export via phpMyAdmin).
6. **Quarterly Restore Verification Checklist:**
   - Pick the latest `daily` DB dump (decrypt with `openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass env:BACKUP_PASSPHRASE -in file.sql.gz.enc -out file.sql.gz`).
   - Restore into an isolated staging/temp MySQL database (`gunzip -c file.sql.gz | mysql -u ... -p temp_db`).
   - Run `MYSQL_DATABASE=temp_db npm run db:verify` and spot-check row counts in `users`, `tutor_profiles`, `leads`, and `audit_logs`.
   - Extract the matching `private-uploads-*.tar.gz` into a temp directory and verify checksums/readability (and `DOC_ENCRYPTION_KEY` decryption if enabled).
   - Drop the temp DB and record the restore drill date and outcome.

## 9. Rollback Procedure
- **Application Rollback (Zero Data Loss):**
  1. In hPanel Git deployment history, redeploy the previous known-good commit/tag (or `git revert <bad-commit> && git push origin main`).
  2. Never delete or modify already-applied migration files — checksum drift protection will refuse to run. Write a forward-fix migration if schema changes must be undone.
- **Database Rollback (Last Resort):**
  1. Stop traffic briefly or enable maintenance page.
  2. Restore the pre-deploy `backup-YYYY-MM-DD.sql` dump into MySQL.
  3. Confirm `npm run db:migrate:status` matches the rolled-back app version.

## 10. Post-Deployment Verification
Run the repeatable smoke test against production immediately after deploying:
```bash
BASE_URL=https://gurukhojo.com SMOKE_JWT_SECRET="<prod-jwt-secret>" npm run test:smoke
```
Also verify manually:
- `GET /api/health` returns `{"status":"ok","backend":"mysql","db":"connected"}`.
- Legal pages (`/privacy`, `/terms`, `/disclaimer`, `/contact`) contain real operator details (no `[OPERATOR_TO_FILL]` left).
- HTTPS redirects properly and `/api/v1/admin/kpi` returns `401` when unauthenticated.
- Confirm `NEXT_PUBLIC_CONTACT_*` and `NEXT_PUBLIC_OPERATOR_*` env vars are set in hPanel (rendered dynamically on `/contact`) and `NEXT_PUBLIC_USE_MOCK_FALLBACK=false`.
