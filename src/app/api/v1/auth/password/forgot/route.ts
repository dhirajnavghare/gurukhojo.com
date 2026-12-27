import { after, NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getSiteUrl } from "@/lib/env";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, getClientIp, isSameOriginRequest } from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { isSmtpConfigured } from "@/lib/server/integrations";
import { generateResetToken } from "@/lib/server/password";
import { smtpEmailProvider, withProviderRetry } from "@/lib/server/providers";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { readBoundedJson } from "@/lib/server/request-guards";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GENERIC_OK =
  "If an eligible account exists for that email address, a password reset link has been sent.";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const ip = getClientIp(req) || "unknown";
  const ipLimit = checkRateLimit(`pwd_forgot_ip:${ip}`, 10, 60 * 60 * 1000);
  if (!ipLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      `Too many reset requests. Retry in ${ipLimit.retryAfterSecs}s.`,
      429
    );
  }

  const bundle = await getRuntimeConfig();
  if (!bundle.capabilities.passwordAuthActive || !isSmtpConfigured()) {
    return apiError(
      "PROVIDER_UNAVAILABLE",
      "Email password recovery is not currently enabled.",
      503
    );
  }

  const parsed = await readBoundedJson<{ email?: string }>(req);
  if ("error" in parsed) return parsed.error;
  const body = parsed.data;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email)) {
    return apiError("VALIDATION_ERROR", "Enter a valid email address.", 400);
  }

  const acctLimit = checkRateLimit(`pwd_forgot_email:${email}`, 5, 60 * 60 * 1000);
  if (!acctLimit.allowed) {
    return NextResponse.json({ message: GENERIC_OK });
  }

  const pool = getMysqlPool();
  if (!pool) {
    return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT id, account_status FROM users WHERE email = ? AND email_verified = 1 AND deleted_at IS NULL LIMIT 1",
    [email]
  );
  if (rows.length === 0 || rows[0].account_status === "SUSPENDED" || rows[0].account_status === "DELETED") {
    return NextResponse.json({ message: GENERIC_OK });
  }

  const userId = String(rows[0].id);
  const { rawToken, tokenHash } = generateResetToken();
  const id = uuidv7();
  // Invalidate prior unused tokens before issuing a fresh reset link.
  await pool.query(
    "UPDATE password_reset_tokens SET used_at = NOW(3) WHERE user_id = ? AND used_at IS NULL",
    [userId]
  );
  await pool.query(
    `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at)
     VALUES (?, ?, ?, DATE_ADD(NOW(3), INTERVAL 30 MINUTE))`,
    [id, userId, tokenHash]
  );

  const baseUrl = getSiteUrl();
  const resetUrl = `${baseUrl}/auth?reset_token=${encodeURIComponent(rawToken)}`;
  // Dispatch reset email after returning so response timing does not leak account existence.
  after(async () => {
    try {
      const sendRes = await withProviderRetry(() =>
        smtpEmailProvider.send({
          to: email,
          subject: "Reset Your GuruKhojo Password",
          message: `Use this link within 30 minutes to reset your GuruKhojo password:\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
        })
      );
      if (!sendRes.delivered) {
        await pool.query("DELETE FROM password_reset_tokens WHERE id = ?", [id]).catch(() => {});
        console.error("[AUTH:PASSWORD_FORGOT_DELIVERY_FAILED] Failed to deliver reset email.");
      }
    } catch {
      await pool.query("DELETE FROM password_reset_tokens WHERE id = ?", [id]).catch(() => {});
      console.error("[AUTH:PASSWORD_FORGOT_DELIVERY_FAILED] Reset email dispatch threw.");
    }
  });

  // Always return generic 200 to prevent account-existence timing/status oracle.
  return NextResponse.json({ message: GENERIC_OK });
}
