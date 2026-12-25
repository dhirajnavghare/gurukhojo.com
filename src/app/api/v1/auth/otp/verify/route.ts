import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  hashOtpKeyed,
  hmacKeyedHash,
  isDemoModeAllowed,
  isSameOriginRequest,
  safeEqual,
  signJwt,
  writeAuditLog,
} from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rate-limit";
import type { UserRole } from "@/lib/types";

const ALLOWED_VERIFY_PURPOSES = new Set(["LOGIN", "REGISTRATION", "LEAD_SUBMIT"]);

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin verification request rejected.", 403);
  }
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`otp_verify_ip:${ip}`, 30, 15 * 60 * 1000);
  if (!rl.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", `Too many verification attempts. Retry in ${rl.retryAfterSecs}s.`, 429);
  }

  const body = (await req.json().catch(() => ({}))) as {
    mobile?: string;
    otp_code?: string;
    purpose?: string;
    consent_accepted?: boolean;
    declared_age?: number;
    guardian_mobile?: string;
    guardian_otp_code?: string;
    full_name?: string;
  };

  const mobile = (body.mobile || "").replace(/\D/g, "");
  const otpCode = (body.otp_code || "").trim();
  const purpose = body.purpose || "LOGIN";

  if (!ALLOWED_VERIFY_PURPOSES.has(purpose)) {
    return apiError("VALIDATION_ERROR", "Invalid verification purpose.", 400);
  }

  if (!/^[6-9]\d{9}$/.test(mobile) || !/^\d{6}$/.test(otpCode)) {
    return apiError("VALIDATION_ERROR", "Valid 10-digit mobile and 6-digit OTP required.", 400);
  }

  const isStudentFlow = purpose === "LEAD_SUBMIT" || purpose === "REGISTRATION";
  if (isStudentFlow && !body.consent_accepted) {
    return apiError("CONSENT_REQUIRED", "DPDP Act 2023 consent is required.", 400);
  }
  const isMinor = typeof body.declared_age === "number" && body.declared_age < 18;
  const cleanGuardianMobile = (body.guardian_mobile || "").replace(/\D/g, "");
  const cleanGuardianOtp = (body.guardian_otp_code || "").trim();
  if (
    purpose === "LEAD_SUBMIT" &&
    isMinor &&
    (!/^[6-9]\d{9}$/.test(cleanGuardianMobile) ||
      !/^\d{6}$/.test(cleanGuardianOtp) ||
      cleanGuardianMobile === mobile)
  ) {
    return apiError(
      "PARENTAL_CONSENT_REQUIRED",
      "Minor student requires a separate parent/guardian mobile and 6-digit PARENTAL_CONSENT OTP.",
      400
    );
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    if (otpCode !== "123456" || (isMinor && purpose === "LEAD_SUBMIT" && cleanGuardianOtp !== "123456")) {
      return apiError("OTP_INVALID", "In demo mode, use OTP 123456.", 400);
    }
    const role: UserRole = purpose === "REGISTRATION" ? "TUTOR" : "STUDENT";
    const { token } = signJwt({
      userId: `usr_demo_${mobile.slice(-4)}`,
      role,
      mobile,
      sessionId: uuidv7(),
    });
    const res = NextResponse.json({ token, user_id: `usr_demo_${mobile.slice(-4)}`, role, source: "demo" });
    res.cookies.set("gk_jwt", token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 86400 });
    return res;
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [otpRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, otp_hash, salt, attempt_count, expires_at
       FROM otp_verifications
       WHERE mobile = ? AND purpose = ? AND verified = 0
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [mobile, purpose]
    );
    if (otpRows.length === 0) {
      await conn.rollback();
      return apiError("OTP_NOT_FOUND", "No pending OTP found for this mobile and purpose.", 400);
    }
    const rec = otpRows[0];
    if (new Date(rec.expires_at).getTime() < Date.now()) {
      await conn.rollback();
      return apiError("OTP_EXPIRED", "OTP has passed its 5-minute validity window.", 400);
    }
    if (Number(rec.attempt_count) >= 3) {
      await conn.rollback();
      return apiError("OTP_MAX_ATTEMPTS_REACHED", "Three failed verification attempts on this OTP.", 400);
    }

    if (!safeEqual(hashOtpKeyed(otpCode, rec.salt), rec.otp_hash)) {
      await conn.query("UPDATE otp_verifications SET attempt_count = attempt_count + 1 WHERE id = ?", [rec.id]);
      await conn.commit();
      return apiError("OTP_INVALID", "The OTP code is incorrect.", 400);
    }

    // Verify mandatory guardian PARENTAL_CONSENT OTP for minors (§19.3)
    let parentalConsent = false;
    let parentalMobileHash: string | null = null;
    if (isMinor && purpose === "LEAD_SUBMIT") {
      const [gRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, otp_hash, salt, attempt_count, expires_at
         FROM otp_verifications
         WHERE mobile = ? AND purpose = 'PARENTAL_CONSENT' AND verified = 0
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [cleanGuardianMobile]
      );
      if (gRows.length === 0) {
        await conn.rollback();
        return apiError("PARENTAL_CONSENT_REQUIRED", "No pending PARENTAL_CONSENT OTP for guardian mobile.", 400);
      }
      const gRec = gRows[0];
      if (new Date(gRec.expires_at).getTime() < Date.now()) {
        await conn.rollback();
        return apiError("OTP_EXPIRED", "Guardian OTP has expired.", 400);
      }
      if (Number(gRec.attempt_count) >= 3) {
        await conn.rollback();
        return apiError("OTP_MAX_ATTEMPTS_REACHED", "Max attempts reached on guardian OTP.", 400);
      }
      if (!safeEqual(hashOtpKeyed(cleanGuardianOtp, gRec.salt), gRec.otp_hash)) {
        await conn.query("UPDATE otp_verifications SET attempt_count = attempt_count + 1 WHERE id = ?", [gRec.id]);
        await conn.commit();
        return apiError("OTP_INVALID", "Guardian OTP code is incorrect.", 400);
      }
      await conn.query("DELETE FROM otp_verifications WHERE id = ?", [gRec.id]);
      parentalConsent = true;
      parentalMobileHash = hmacKeyedHash(cleanGuardianMobile);
    }

    // Hard-delete used OTP (§2.2)
    await conn.query("DELETE FROM otp_verifications WHERE id = ?", [rec.id]);

    // Find or create user
    const [users] = await conn.query<RowDataPacket[]>(
      "SELECT id, role, account_status FROM users WHERE mobile = ? AND deleted_at IS NULL LIMIT 1",
      [mobile]
    );

    let userId: string;
    let role: UserRole;

    if (users.length > 0) {
      if (users[0].account_status === "SUSPENDED") {
        await conn.rollback();
        return apiError("ACCOUNT_SUSPENDED", "Account is suspended.", 403);
      }
      if (users[0].account_status === "DELETED") {
        await conn.rollback();
        return apiError("ACCOUNT_DELETED", "Account has been deleted.", 403);
      }
      userId = users[0].id;
      role = users[0].role as UserRole;
      await conn.query(
        "UPDATE users SET last_login_at = NOW(3), mobile_verified = 1 WHERE id = ?",
        [userId]
      );
      if (role === "TUTOR") {
        await conn.query(
          "UPDATE tutor_profiles SET is_inactive = 0, last_login_at = NOW(3) WHERE user_id = ?",
          [userId]
        );
      }
    } else if (purpose === "LOGIN") {
      await conn.rollback();
      return apiError("ACCOUNT_NOT_FOUND", "No account registered for this mobile number.", 404);
    } else {
      userId = uuidv7();
      role = purpose === "REGISTRATION" ? "TUTOR" : "STUDENT";
      await conn.query(
        `INSERT INTO users (id, mobile, mobile_verified, role, account_status, full_name, last_login_at)
         VALUES (?, ?, 1, ?, ?, ?, NOW(3))`,
        [userId, mobile, role, role === "TUTOR" ? "PENDING" : "ACTIVE", body.full_name ?? null]
      );
      if (role === "TUTOR") {
        await conn.query(
          "INSERT INTO tutor_profiles (id, user_id, last_login_at) VALUES (?, ?, NOW(3))",
          [uuidv7(), userId]
        );
      } else {
        await conn.query(
          "INSERT INTO student_profiles (id, user_id, full_name) VALUES (?, ?, ?)",
          [uuidv7(), userId, body.full_name ?? null]
        );
      }
    }

    if (isStudentFlow && body.consent_accepted) {
      await conn.query(
        `INSERT INTO consent_logs (id, user_id, consent_version, purpose, ip_address, parental_consent, parental_mobile_hash)
         VALUES (?, ?, 'v30.1', ?, ?, ?, ?)`,
        [uuidv7(), userId, purpose, getClientIp(req), parentalConsent ? 1 : 0, parentalMobileHash]
      );
    }

    const sessionId = uuidv7();
    const { token, tokenHash, expiresAt } = signJwt({ userId, role, mobile, sessionId });
    await conn.query(
      `INSERT INTO sessions (id, user_id, token_hash, ip_address, user_agent, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sessionId, userId, tokenHash, getClientIp(req), req.headers.get("user-agent") ?? null, expiresAt]
    );

    await conn.commit();

    await writeAuditLog({
      actorId: userId,
      action: "AUTH_LOGIN",
      entityType: "users",
      entityId: userId,
      newValue: { purpose, role },
      ipAddress: getClientIp(req),
    });

    const res = NextResponse.json({ token, user_id: userId, role, source: "mysql" });
    res.cookies.set("gk_jwt", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 86400,
    });
    return res;
  } catch (err) {
    await conn.rollback();
    console.error("[AUTH:OTP_VERIFY_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "OTP verification failed. Please try again.", 500);
  } finally {
    conn.release();
  }
}
