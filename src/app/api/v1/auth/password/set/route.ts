import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import {
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from "@/lib/server/password";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { readBoundedJson } from "@/lib/server/request-guards";

/**
 * POST /api/v1/auth/password/set
 * Allows an authenticated user to set an initial password or rotate an existing one.
 * Requires `current_password` re-authentication when a password is already configured.
 * Revokes all other active sessions on change.
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const bundle = await getRuntimeConfig();
  if (!bundle.capabilities.passwordAuthActive) {
    return apiError("FEATURE_DISABLED", "Password authentication is currently disabled.", 503);
  }
  const auth = await requireAuth(req);
  if ("error" in auth) return auth.error;

  const rl = checkRateLimit(`pwd_set:${auth.user.sub}`, 8, 15 * 60 * 1000);
  if (!rl.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      `Too many password update attempts. Retry in ${rl.retryAfterSecs}s.`,
      429
    );
  }

  const parsed = await readBoundedJson<{ current_password?: string; new_password?: string }>(req, 16 * 1024);
  if ("error" in parsed) return parsed.error;
  const body = parsed.data;
  const policy = validatePasswordPolicy(body.new_password);
  if (!policy.ok) {
    return apiError("VALIDATION_ERROR", policy.error, 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
  }

  // Hash the candidate password BEFORE acquiring the FOR UPDATE row lock (avoids holding locks during scrypt/argon2id).
  const newHash = await hashPassword(policy.password);
  const conn = await pool.getConnection();
  let hadPassword = false;
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id, email, email_verified, password_hash FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
      [auth.user.sub]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "User not found.", 404);
    }
    if (!rows[0].email || Number(rows[0].email_verified) !== 1) {
      await conn.rollback();
      return apiError(
        "VALIDATION_ERROR",
        "A verified email address is required on your account before enabling password sign-in.",
        400
      );
    }

    hadPassword = Boolean(rows[0].password_hash);
    if (hadPassword) {
      const ok = await verifyPassword(String(body.current_password || ""), String(rows[0].password_hash));
      if (!ok) {
        await conn.rollback();
        return apiError("INVALID_CREDENTIALS", "Current password is incorrect.", 401);
      }
    }

    await conn.query(
      "UPDATE users SET password_hash = ?, password_updated_at = NOW(3) WHERE id = ?",
      [newHash, auth.user.sub]
    );
    // Revoke all other sessions while keeping the caller's current verified session active.
    await conn.query(
      "UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND id <> ? AND revoked_at IS NULL",
      [auth.user.sub, auth.user.jti]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  await writeAuditLog({
    actorId: auth.user.sub,
    action: hadPassword ? "PASSWORD_CHANGED" : "PASSWORD_SET",
    entityType: "users",
    entityId: auth.user.sub,
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ message: "Password saved. Other sessions have been signed out." });
}
