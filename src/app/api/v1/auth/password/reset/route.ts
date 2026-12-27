import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isSameOriginRequest,
  safeEqual,
  writeAuditLog,
} from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import {
  hashPassword,
  hashResetToken,
  validatePasswordPolicy,
} from "@/lib/server/password";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { readBoundedJson } from "@/lib/server/request-guards";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`pwd_reset_ip:${ip}`, 15, 15 * 60 * 1000);
  if (!rl.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      `Too many reset attempts. Retry in ${rl.retryAfterSecs}s.`,
      429
    );
  }

  const bundle = await getRuntimeConfig();
  if (!bundle.capabilities.passwordAuthActive) {
    return apiError("FEATURE_DISABLED", "Password authentication is currently disabled.", 503);
  }

  const parsed = await readBoundedJson<{ token?: string; new_password?: string }>(req);
  if ("error" in parsed) return parsed.error;
  const body = parsed.data;
  const rawToken = typeof body.token === "string" ? body.token.trim() : "";
  if (!rawToken || rawToken.length < 20 || rawToken.length > 200) {
    return apiError("VALIDATION_ERROR", "Invalid or expired reset token.", 400);
  }
  const policy = validatePasswordPolicy(body.new_password);
  if (!policy.ok) {
    return apiError("VALIDATION_ERROR", policy.error, 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
  }

  const tokenHash = hashResetToken(rawToken);
  // Hash outside the DB transaction so scrypt never holds a FOR UPDATE row lock.
  const newHash = await hashPassword(policy.password);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT prt.id, prt.user_id, prt.token_hash, prt.expires_at, prt.used_at,
              IF(prt.expires_at <= NOW(3), 1, 0) AS is_expired
       FROM password_reset_tokens prt
       JOIN users u ON u.id = prt.user_id
       WHERE prt.token_hash = ?
         AND u.deleted_at IS NULL
         AND u.account_status NOT IN ('SUSPENDED', 'DELETED')
       LIMIT 1 FOR UPDATE`,
      [tokenHash]
    );
    if (
      rows.length === 0 ||
      !safeEqual(String(rows[0].token_hash), tokenHash) ||
      rows[0].used_at !== null ||
      Number(rows[0].is_expired) === 1
    ) {
      await conn.rollback();
      return apiError("INVALID_TOKEN", "Reset link is invalid, used, or expired.", 400);
    }

    const userId = String(rows[0].user_id);
    await conn.query(
      "UPDATE users SET password_hash = ?, password_updated_at = NOW(3) WHERE id = ?",
      [newHash, userId]
    );
    await conn.query(
      "UPDATE password_reset_tokens SET used_at = NOW(3) WHERE user_id = ? AND used_at IS NULL",
      [userId]
    );
    // Revoke ALL active sessions on password reset so compromised sessions cannot persist.
    await conn.query(
      "UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL",
      [userId]
    );
    await conn.commit();

    await writeAuditLog({
      actorId: userId,
      action: "PASSWORD_RESET",
      entityType: "users",
      entityId: userId,
      ipAddress: ip,
    });
    return NextResponse.json({
      message: "Password reset complete. Please sign in with your new password.",
    });
  } catch (err) {
    await conn.rollback();
    console.error("[AUTH:PASSWORD_RESET_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to reset password right now.", 500);
  } finally {
    conn.release();
  }
}
