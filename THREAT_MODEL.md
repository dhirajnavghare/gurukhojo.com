# GuruKhojo — Threat Model (STRIDE)

**Last Updated:** 2026-12-27  
**Assets Protected:** Student/parent contact details (`mobile`, `email`, `name`), minor/guardian consent records, tutor government ID & educational uploads, operator/admin credentials & session JWTs, immutable `audit_logs` & `consent_logs`, backup archives, lead-routing fairness integrity.

## Trust Boundaries
1. **Internet ↔ Edge / Hostinger TLS Proxy ↔ Next.js App Router (`proxy.ts` + API Route Handlers)**
2. **Next.js App ↔ MySQL 8.0 / MariaDB 10.6+ (parameterized SQL, optional TLS)**
3. **Next.js App ↔ Private Local Disk (`.private-uploads/`, `0700`/`0600`, `GKE2` encrypted)**
4. **Next.js App ↔ External Providers (Hostinger SMTP, MSG91 SMS, optional TCP ClamAV)**
5. **GitHub Actions CI/CD ↔ Secrets / Staging (`qa`) / Production (`main`)**

## STRIDE Analysis

| Category | Key Threats | Controls Implemented | Residual Risk |
|---|---|---|---|
| **Spoofing** | Forged JWTs (`alg=none`), spoofed `CF-Connecting-IP`/`X-Real-IP`, fake OTPs, phishing/session hijack | HS256-only JWT + live DB revocation + role check; gated proxy header trust + `net.isIP()`; HMAC-SHA256 OTP + 3-attempt cap; `HttpOnly; SameSite=Lax; Secure` cookie (removed JWT from JSON body); `scrypt N=32768` / opt-in `Argon2id` | Enable MFA step-up before turning on `auth_password_enabled` for privileged accounts |
| **Tampering** | SQLi, CSRF, ciphertext/backup bit-flipping, altered audit/consent logs, migration drift, lockfile tampering | 100% parameterized SQL; `Origin` + `Sec-Fetch-Site` CSRF; `GKE2`/`GKB2`/`GKPQ` AEAD with AAD; immutable DB triggers (`trg_audit_no_*`, `trg_consent_no_*`); `017` `BEFORE UPDATE` self-complaint trigger; `SHA-256` migration checks; `Ed25519+ML-DSA-65` manifest signing; `SBOM.json` | Single shared MySQL user on Hostinger shared hosting can theoretically `DROP TRIGGER` — split DB roles on VPS/RDS |
| **Repudiation** | Disputed lead acceptance, admin override, deletion, or consent | Append-only `audit_logs` & `consent_logs` with actor ID, validated IP, timestamps, `old_value`/`new_value`, HMAC-keyed erasure identifiers | Off-DB cold-storage archival export must be scheduled operationally |
| **Information Disclosure** | Pre-accept student contact leak, public GPS leak, ID doc exposure, token in URL history/logs, HNDL on backups, unmasked QA reports | SQL `IF(la.status='ACCEPTED', ..., NULL)`; zero `lat`/`lng` in search; `AGENCY:<id>` blocked from tutor docs; magic bytes + `attachment` + `nosniff`; `history.replaceState` token scrubbing; `GKPQ` hybrid PQC backup mode; prod `html-report` upload removed | Move email tokens to URL fragments; enable `DOC_ENCRYPTION_KEYRING`, `HASH_SECRET`, `BACKUP_PQC_PUBLIC_KEY_FILE`, and Cloudflare TLS 1.3 |
| **Denial of Service** | OTP/SMS pumping, spoofed-IP rate-limit eviction, oversized JSON/multipart OOM, ReDoS (`nodemailer`) | Non-deleting OTP 1h tracking (`SEC-H01`); isolated IP vs account rate-limit pools; `readBoundedJson` & pre-`formData` size caps; `nodemailer@11.4.0`; 5s provider timeouts; bounded caches | Multi-worker rate limiting resets on restart — add Cloudflare WAF/rate rules at edge; wire CAPTCHA |
| **Elevation of Privilege** | Cross-agency IDOR, cross-tutor complaints, unauthorized staff module access, demo admin seed in prod | `resolveAgencyScope()`, `requireStaffPermission()`, `target_assigned_to_lead` complaint check (`SEC-H03`), `ACTIVE` agency gate on `agency/staff`, fail-closed `migrate.mjs --seed`, atomic `FOR UPDATE` guards | Add dedicated read-only synthetic prod QA user instead of `QA_PROD_MAIN_ADMIN_JWT` |
