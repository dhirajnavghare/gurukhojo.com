# Security Policy

## Supported Versions
Only the latest commit on the `main` branch receives security updates.

## Reporting a Vulnerability
Please **do not** open a public GitHub issue for security vulnerabilities, credential leaks, PII exposure, or authentication bypasses.

Instead, report vulnerabilities privately to the maintainer email listed on the website's `/contact` page (or via GitHub Private Vulnerability Reporting if enabled on this repository).

Please include:
- Affected route, file, or endpoint
- Steps to reproduce or proof of concept
- Potential impact (data exposure, privilege escalation, DoS, etc.)
- Suggested mitigation (optional)

We aim to acknowledge reports within **48 hours** and provide a status update or patch plan within **7 days**.

## Security Guarantees & Expectations
- **Secrets:** Never commit `.env`, `.env.local`, JWT secrets, DB passwords, or SMS/S3 keys.
- **Production guard:** `src/lib/server/auth.ts` refuses to run in `NODE_ENV=production` without a strong `JWT_SECRET`.
- **Headers:** `next.config.ts` sets `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, and `Content-Security-Policy` (without `'unsafe-eval'` in production).
- **Government IDs:** Do not enable real ID uploads until encrypted private storage, malware scanning, and redaction are actively configured.
