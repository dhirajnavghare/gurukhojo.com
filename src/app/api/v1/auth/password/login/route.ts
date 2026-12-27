import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isSameOriginRequest,
  signJwt,
  writeAuditLog,
} from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { hashPassword, needsPasswordRehash, verifyPassword } from "@/lib/server/password";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { readBoundedJson } from "@/lib/server/request-guards";
import type { UserRole } from "@/lib/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin login request rejected.", 403);
  }
  const ip = getClientIp(req) || "unknown";
  const ipLimit = checkRateLimit(`pwd_login_ip:${ip}`, 15, 15 * 60 * 1000);
  if (!ipLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      `Too many sign-in attempts. Retry in ${ipLimit.retryAfterSecs}s.`,
      429
    );
  }

  const bundle = await getRuntimeConfig();
  if (!bundle.capabilities.passwordAuthActive) {
    return apiError(
      "FEATURE_DISABLED",
      "Password sign-in is disabled. Please sign in with a one-time verification code.",
      503
    );
  }

  const parsed = await readBoundedJson<{ email?: string; password?: string }>(req, 16 * 1024);
  if ("error" in parsed) return parsed.error;
  const body = parsed.data;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!EMAIL_RE.test(email) || !password || password.length > 128) {
    return apiError("VALIDATION_ERROR", "Valid email and password are required.", 400);
  }

  const acctLimit = checkRateLimit(`pwd_login_acct:${email}`, 8, 15 * 60 * 1000);
  if (!acctLimit.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      `Too many failed attempts for this account. Retry in ${acctLimit.retryAfterSecs}s.`,
      429
    );
  }

  const pool = getMysqlPool();
  if (!pool) {
    return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, role, account_status, mobile, email, email_verified, password_hash
     FROM users
     WHERE email = ? AND email_verified = 1 AND deleted_at IS NULL
     LIMIT 1`,
    [email]
  );
  const user = rows[0];
  // Always execute scrypt verify (even when account does not exist) to reduce timing side-channels.
  const passwordOk = await verifyPassword(password, user?.password_hash ?? null);
  if (!user || !passwordOk) {
    await writeAuditLog({
      actorId: user?.id ?? null,
      action: "PASSWORD_LOGIN_FAILED",
      entityType: "users",
      entityId: user?.id ?? undefined,
      ipAddress: ip,
    });
    return apiError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  if (user.account_status === "SUSPENDED" || user.account_status === "DELETED") {
    return apiError("FORBIDDEN", "This account is currently unavailable.", 403);
  }

  const sessionId = uuidv7();
  const identifier = String(user.mobile || user.email || user.id);
  let signed: ReturnType<typeof signJwt>;
  try {
    signed = signJwt({
      userId: String(user.id),
      role: user.role as UserRole,
      mobile: identifier,
      sessionId,
      expiryHours: bundle.capabilities.sessionExpiryHours,
    });
  } catch (err) {
    console.error("[AUTH:JWT_CONFIG_ERROR]", err instanceof Error ? err.message : err);
    return apiError("AUTH_UNAVAILABLE", "Authentication service is temporarily misconfigured.", 503);
  }
  const { token, tokenHash, expiresAt } = signed;

  await pool.query(
    `INSERT INTO sessions (id, user_id, token_hash, ip_address, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      sessionId,
      user.id,
      tokenHash,
      ip === "unknown" ? null : ip,
      (req.headers.get("user-agent") || "").slice(0, 255) || null,
      expiresAt,
    ]
  );
  await pool.query("UPDATE users SET last_login_at = NOW(3) WHERE id = ?", [user.id]);
  // Transparent progressive rehash when PASSWORD_HASH_ALG upgrades or SCRYPT_N increases.
  if (needsPasswordRehash(user.password_hash ? String(user.password_hash) : null)) {
    const upgraded = await hashPassword(password).catch(() => null);
    if (upgraded) {
      await pool
        .query("UPDATE users SET password_hash = ?, password_updated_at = NOW(3) WHERE id = ?", [upgraded, user.id])
        .catch(() => {});
    }
  }
  if (user.role === "TUTOR") {
    await pool.query(
      "UPDATE tutor_profiles SET is_inactive = 0, last_login_at = NOW(3) WHERE user_id = ?",
      [user.id]
    );
  }
  await writeAuditLog({
    actorId: String(user.id),
    action: "PASSWORD_LOGIN_SUCCESS",
    entityType: "sessions",
    entityId: sessionId,
    ipAddress: ip,
  });

  const res = NextResponse.json({
    user_id: user.id,
    role: user.role,
    session_id: sessionId,
  });
  res.cookies.set("gk_jwt", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return res;
}
