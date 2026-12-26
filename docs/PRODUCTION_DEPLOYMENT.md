# GuruKhojo — Production Deployment Guide (Hostinger Premium)

**Production Domain:** `https://gurukhojo.com` (`main` branch)  
**Staging Domain:** `https://qa.gurukhojo.com` (`qa` branch)  
**Hosting:** Hostinger Premium Web Hosting (Node.js 20 or 22, MySQL 8.0 / MariaDB 10.6+)

> For the shorter operator runbook and quarterly restore drill steps, see [DEPLOYMENT_HOSTINGER.md](../DEPLOYMENT_HOSTINGER.md).

---

## 1. Hosting Requirements
- **Runtime:** Node.js `>=20.9.0` (select Node.js `22` LTS in Hostinger hPanel; `>=22.18.0` is required to run `.mts` unit tests natively in CI/dev).
- **Database:** MySQL 8.0 or MariaDB 10.6+ created via hPanel → Databases.
- **No VPS required:** No Docker, Redis, Postgres, root access, or resident daemons.
- **Branch workflow:** Open PRs `feature/*` or `test` → `qa` (auto-runs CI & deploys staging), then PR `qa` → `main` (`enforce-main-source.yml` blocks non-`qa` PRs into `main`).

---

## 2. Build & Start Commands (hPanel Node.js App)
- **Install:** `npm install` (runs automatically on Hostinger Git deploy).
- **Build command:** `npm run build`  
  Executes in sequence (safe when DB env vars are present during build):
  1. `node scripts/migrate.mjs --if-configured` (`001`, `003`–`016` with SHA-256 checksum tracking & advisory lock)
  2. `node scripts/schema-verify.mjs --if-configured` (verifies `v016`: 42 tables, 2 views, 9 triggers)
  3. `node scripts/seed-reference.mjs --if-configured` (runs `reference_data_v1` once per DB — deleted rows stay deleted)
  4. `node scripts/bootstrap-admin.mjs --if-configured` (creates/promotes initial `MAIN_ADMIN` only when 0 active admins exist)
  5. `next build`
- **Start command:** `npm run start` (`next start`, binds Hostinger `PORT`).
- **CI/Manual full deploy script:** `npm run deploy`.

---

## 3. Production Environment Variables Checklist (Set in hPanel — Never Commit)

| Variable | Required | Notes |
|---|---|---|
| `APP_ENV` / `NEXT_PUBLIC_APP_ENV` | Yes | `production` on prod; `staging` on `qa.gurukhojo.com` (emits `noindex` + `Disallow: /`) |
| `NEXT_PUBLIC_SITE_URL` | Yes | `https://gurukhojo.com` (or `https://qa.gurukhojo.com` on staging) |
| `NEXT_PUBLIC_API_URL` | Yes | `/api/v1` |
| `NEXT_PUBLIC_USE_MOCK_FALLBACK` | Yes | `false` in both staging and production |
| `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | Yes | From hPanel → Databases |
| `MYSQL_POOL_LIMIT` | Recommended | `5` (safe for shared hosting) |
| `MYSQL_SSL` | Recommended | `true` for remote TLS MySQL connections |
| `MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL` | Optional | Keep `false` on untrusted networks |
| `JWT_SECRET` | Yes | Random 256-bit secret (`>=32` chars) |
| `HASH_SECRET` | Optional | Separate random secret for keyed HMAC hashes (defaults to `JWT_SECRET`) |
| `JWT_EXPIRY_HOURS` | Yes | `24` |
| `CRON_SECRET` | Yes | Random bearer token for `/api/v1/cron/run` |
| `BUILD_SHA` | Optional | Commit SHA surfaced by `/api/v1/ready` |
| `RUN_MIGRATIONS_ON_BUILD` / `RUN_SEED_ON_BUILD` | Optional | Keep `true` unless run strictly outside Hostinger build hook |
| `ALLOW_DESTRUCTIVE_MIGRATION` | Optional | Keep `false` unless running an explicitly approved destructive migration |
| `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_OPERATOR_NAME`, `NEXT_PUBLIC_OPERATOR_CITY` | Yes (launch) | Populates `/contact` and removes the unconfigured operator banner |
| `NEXT_PUBLIC_CONTACT_PHONE`, `NEXT_PUBLIC_SOCIAL_LINKS` | Optional | Public support phone & HTTPS social profile URLs for JSON-LD `sameAs` |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_MOBILE`, `BOOTSTRAP_ADMIN_NAME` | Initial setup | No-op once an active `MAIN_ADMIN` exists |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Optional* | Hostinger SMTP (`smtp.hostinger.com:465`) — *required if SMS is unset* |
| `DOC_ENCRYPTION_KEY` | Recommended | 64 hex chars (32 bytes) for AES-256-GCM encryption of local private uploads |
| `PRIVATE_UPLOAD_DIR` | Optional | Defaults to `.private-uploads/` outside `public_html` |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID_{OTP,LEAD,VERIFICATION,ALERT,SYSTEM}` | Optional | SMS OTP & alerts |
| `CLAMAV_HOST`, `CLAMAV_PORT` | Optional | External TCP ClamAV scanner |
| `AWS_REGION`, `S3_BUCKET_STAGING`, `S3_BUCKET_PERMANENT` | Optional | Reserved for future S3 migration |
| `BACKUP_DIR`, `BACKUP_PASSPHRASE` | Recommended | Used by `scripts/backup.sh` (keep `BACKUP_DIR` outside `public_html`) |

---

## 4. Background Cron Jobs (hPanel → Cron Jobs)
1. **Application Jobs (every 10–15 min):**
   ```bash
   curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" -H "Content-Type: application/json" -d '{"job":"all"}' https://gurukhojo.com/api/v1/cron/run
   ```
2. **DB Snapshot (every 6 hours, 7-day retention):**
   ```bash
   set -a && source ~/domains/gurukhojo.com/hbuilds/config/.env && set +a && bash ~/domains/gurukhojo.com/hbuilds/last-source/scripts/backup.sh incremental
   ```
3. **Full DB + Private Uploads Backup (daily, 30-day retention):**
   ```bash
   set -a && source ~/domains/gurukhojo.com/hbuilds/config/.env && set +a && bash ~/domains/gurukhojo.com/hbuilds/last-source/scripts/backup.sh daily
   ```
   *Sync `$HOME/backups/gurukhojo` daily to separate encrypted off-host cloud storage.*

---

## 5. Health, Verification & Rollback
- **Health probes:** `GET /api/health` (DB ping), `GET /api/v1/ready` (DB ping latency, cache stats, provider status).
- **Post-deploy smoke:** `BASE_URL=https://gurukhojo.com npm run test:smoke`.
- **App rollback:** Redeploy previous known-good commit in hPanel Git history (never edit or delete already-applied migrations; write a forward-fix migration instead).
- **DB rollback:** Run `scripts/backup.sh daily` before major schema changes; restore the `.sql.gz` (decrypt with `openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass env:BACKUP_PASSPHRASE` if encrypted) into MySQL, then confirm `npm run db:verify`.
- **Quarterly restore drill:** Decrypt latest daily archive → restore into temp DB → run `db:verify` + row-count check → test extracting `.private-uploads` & `DOC_ENCRYPTION_KEY` decryption → drop temp DB and log date.
