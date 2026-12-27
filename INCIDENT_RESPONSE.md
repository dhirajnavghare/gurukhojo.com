# GuruKhojo — Incident Response & Recovery Playbook

**Jurisdiction:** India (CERT-In Directions, 2022 — **6-hour reporting window** for covered cybersecurity incidents; DPDP Act, 2023 & DPDP Rules, 2025 breach notification obligations once substantive rules commence 13 May 2027).

## 1. Severity Classification
- **SEV-1 (Critical):** Active credential/secret leak, suspected DB or `.private-uploads` breach, RCE, unauthorized `MAIN_ADMIN` access, unredacted government ID exposure.
- **SEV-2 (High):** Auth/RBAC bypass, mass OTP/SMS pumping, confirmed malware upload bypass, extended outage with data risk.
- **SEV-3 (Medium/Low):** Isolated phishing/abuse report, transient rate-limit spike, dependency advisory without active exploitation.

## 2. Containment Steps (First 30 Minutes)
1. **Preserve evidence first** (copy Hostinger runtime logs, `audit_logs`, `abuse_flags`, timestamps — never alter immutable logs).
2. **Revoke compromised credentials immediately:**
   - Rotate `JWT_SECRET` (instantly invalidates **all** active sessions site-wide).
   - Rotate `HASH_SECRET` *(note: invalidates HMAC lookups for pending OTPs and future mobile-hash comparisons — document timestamp)*.
   - Rotate `CRON_SECRET`, `MYSQL_PASSWORD`, `SMTP_PASSWORD`, `MSG91_AUTH_KEY`, and `DOC_ENCRYPTION_KEYRING` (add new `kid` first, re-encrypt, then retire old `kid`).
3. **Disable affected entry points** via Admin Config flags (e.g., disable `auth_password_enabled`, `tutor_registration`, or `lead_generation`) without taking public legal/contact pages offline.
4. **Block abusive actors:** Add abusive mobile numbers to `student_blacklist`, suspend compromised accounts (`users.account_status = 'SUSPENDED'` — revokes active sessions immediately).

## 3. Notification & Reporting
- **CERT-In:** For reportable cybersecurity incidents, notify CERT-In within **6 hours** of detection per CERT-In Directions, 2022 (`incident@cert-in.org.in`).
- **Users & Data Protection Board:** Notify affected individuals with plain-language facts, scope, and mitigation steps (and the Data Protection Board of India once applicable DPDP rules commence).
- **Audit Record:** Log incident summary, timeline, root cause, and remediation actions in `SECURITY_CHANGELOG.md` and internal incident records (never include raw passwords, JWTs, or unredacted IDs).

## 4. Backup Restoration & Quarterly Drill Procedure
```bash
# 1. Verify archive integrity (relative SHA-256 sidecar)
cd "$HOME/backups/gurukhojo/daily" && sha256sum -c db-daily-*.sha256

# 2. Decrypt (GKB2 passphrase OR offline GKPQ hybrid PQC private key)
node /path/to/repo/scripts/crypto-backup.mjs decrypt \
  --in db-daily-YYYYMMDDTHHMMSSZ.sql.gz.gkpq \
  --out /tmp/restore.sql.gz \
  --pqc-privkey /secure/offline/backup-kem-priv.json

# 3. Verify gzip integrity & restore into an ISOLATED staging/drill DB first
gzip -t /tmp/restore.sql.gz
gunzip -c /tmp/restore.sql.gz | mysql -h "$DRILL_HOST" -u "$DRILL_USER" -p "$DRILL_DB"
rm -f /tmp/restore.sql.gz

# 4. Run schema verification against restored database
MYSQL_HOST="$DRILL_HOST" MYSQL_USER="$DRILL_USER" MYSQL_DATABASE="$DRILL_DB" npm run db:verify
```
**Security Disclosure Contact:** Listed publicly on `/contact` and in [SECURITY.md](SECURITY.md) (48h acknowledgment target, 7-day patch plan target).
