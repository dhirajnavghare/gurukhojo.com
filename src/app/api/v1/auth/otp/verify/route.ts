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
import { readBoundedJson } from "@/lib/server/request-guards";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { checkOtpFailureStreak, checkTutorRegistrationIpFraud, isMobileAbuseBlocked } from "@/lib/server/fraud";
import { checkRateLimit } from "@/lib/server/rate-limit";
import type { AuthChannel } from "@/lib/config-schema";
import type { UserRole } from "@/lib/types";

const ALLOWED_VERIFY_PURPOSES = new Set(["LOGIN", "REGISTRATION", "LEAD_SUBMIT"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin verification request rejected.", 403);
  }
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`otp_verify_ip:${ip}`, 30, 15 * 60 * 1000);
  if (!rl.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", `Too many verification attempts. Retry in ${rl.retryAfterSecs}s.`, 429);
  }

  const bundle = await getRuntimeConfig();
  const caps = bundle.capabilities;
  if (caps.effectiveAuthMode === "DISABLED" && !isDemoModeAllowed()) {
    return apiError(
      "AUTH_UNAVAILABLE",
      caps.authUnavailableReason || "Verification services are temporarily unavailable.",
      503
    );
  }

  const parsed = await readBoundedJson<{
    mobile?: string;
    email?: string;
    channel?: string;
    otp_code?: string;
    purpose?: string;
    consent_accepted?: boolean;
    declared_age?: number;
    guardian_mobile?: string;
    guardian_email?: string;
    guardian_channel?: string;
    guardian_otp_code?: string;
    full_name?: string;
  }>(req);
  if ("error" in parsed) return parsed.error;
  const body = parsed.data;

  const purpose = typeof body.purpose === "string" ? body.purpose : "LOGIN";
  if (!ALLOWED_VERIFY_PURPOSES.has(purpose)) {
    return apiError("VALIDATION_ERROR", "Invalid verification purpose.", 400);
  }
  if (purpose === "REGISTRATION" && !caps.features.tutor_registration.effective && !isDemoModeAllowed()) {
    return apiError("FEATURE_DISABLED", caps.features.tutor_registration.reason || "Tutor registration is disabled.", 503);
  }
  if (purpose === "LEAD_SUBMIT" && (!caps.features.student_registration.effective || !caps.features.lead_generation.effective) && !isDemoModeAllowed()) {
    return apiError("FEATURE_DISABLED", caps.features.lead_generation.reason || "Student verification is disabled.", 503);
  }

  const cleanMobile = typeof body.mobile === "string" ? body.mobile.replace(/\D/g, "") : "";
  const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const cleanFullName =
    typeof body.full_name === "string" && body.full_name.trim()
      ? body.full_name.trim().slice(0, 120)
      : null;
  const requestedChannel = typeof body.channel === "string" ? body.channel.toUpperCase() : "";

  let channel: AuthChannel;
  if (requestedChannel === "EMAIL") channel = "EMAIL";
  else if (requestedChannel === "SMS") channel = "SMS";
  else if (caps.effectiveAuthMode === "EMAIL_ONLY") channel = "EMAIL";
  else if (caps.effectiveAuthMode === "SMS_ONLY") channel = "SMS";
  else if (cleanEmail && !cleanMobile) channel = "EMAIL";
  else channel = "SMS";

  if (!isDemoModeAllowed()) {
    if (channel === "EMAIL" && !caps.emailAuthActive) {
      return apiError("PROVIDER_UNAVAILABLE", "Email verification is not enabled on this platform.", 503);
    }
    if (channel === "SMS" && !caps.smsAuthActive) {
      return apiError("PROVIDER_UNAVAILABLE", "SMS verification is not enabled on this platform.", 503);
    }
  }

  // Enforce BOTH channels when auth_mode=BOTH (prevents single-channel bypass)
  const bothRequired = caps.effectiveAuthMode === "BOTH" && !isDemoModeAllowed();
  const secondChannel: AuthChannel = channel === "EMAIL" ? "SMS" : "EMAIL";
  const secondDest = secondChannel === "EMAIL" ? cleanEmail : cleanMobile;
  const bodyObj = body as Record<string, unknown>;
  const secondOtp =
    typeof bodyObj.secondary_otp_code === "string" ? bodyObj.secondary_otp_code.trim() : "";

  const destination = channel === "EMAIL" ? cleanEmail : cleanMobile;
  const otpCode = typeof body.otp_code === "string" ? body.otp_code.trim() : "";
  const otpRe = new RegExp(`^\\d{${caps.otpLength}}$`);

  if (channel === "EMAIL" && !EMAIL_RE.test(destination)) {
    return apiError("VALIDATION_ERROR", "Valid email address required.", 400);
  }
  if (channel === "SMS" && !/^[6-9]\d{9}$/.test(destination)) {
    return apiError("VALIDATION_ERROR", "Valid 10-digit Indian mobile required.", 400);
  }
  if (!otpRe.test(otpCode)) {
    return apiError("VALIDATION_ERROR", `Valid ${caps.otpLength}-digit verification code required.`, 400);
  }
  if (bothRequired) {
    const validSecondDest = secondChannel === "EMAIL" ? EMAIL_RE.test(secondDest) : /^[6-9]\d{9}$/.test(secondDest);
    if (!validSecondDest || !otpRe.test(secondOtp)) {
      return apiError(
        "DUAL_VERIFICATION_REQUIRED",
        `Both email and mobile verification are required. Provide valid ${secondChannel === "EMAIL" ? "email" : "mobile"} and secondary_otp_code.`,
        400
      );
    }
  }

  const isStudentFlow = purpose === "LEAD_SUBMIT" || purpose === "REGISTRATION";
  if (isStudentFlow && !body.consent_accepted) {
    return apiError("CONSENT_REQUIRED", "DPDP Act 2023 consent is required.", 400);
  }

  // §19.3: On student LEAD_SUBMIT and tutor REGISTRATION, treat undeclared or non-numeric age as under-18 (fail closed).
  const isMinor =
    caps.requireGuardianForMinors &&
    (purpose === "LEAD_SUBMIT" || purpose === "REGISTRATION"
      ? typeof body.declared_age !== "number" ||
        !Number.isFinite(body.declared_age) ||
        body.declared_age < 18
      : typeof body.declared_age === "number" &&
        Number.isFinite(body.declared_age) &&
        body.declared_age < 18);
  const gMobile = typeof body.guardian_mobile === "string" ? body.guardian_mobile.replace(/\D/g, "") : "";
  const gEmail = typeof body.guardian_email === "string" ? body.guardian_email.trim().toLowerCase() : "";
  const gChannel: AuthChannel =
    body.guardian_channel === "EMAIL" || (!gMobile && gEmail) ? "EMAIL" : "SMS";
  const gDest = gChannel === "EMAIL" ? gEmail : gMobile;
  const gOtp = typeof body.guardian_otp_code === "string" ? body.guardian_otp_code.trim() : "";
  const validGDest = gChannel === "EMAIL" ? EMAIL_RE.test(gDest) : /^[6-9]\d{9}$/.test(gDest);

  if (purpose === "REGISTRATION" && isMinor) {
    return apiError(
      "ADULT_REQUIRED",
      "Tutors must be at least 18 years old to register on GuruKhojo.",
      400
    );
  }

  if (isMinor && purpose === "LEAD_SUBMIT") {
    if (!isDemoModeAllowed()) {
      if (gChannel === "EMAIL" && !caps.emailAuthActive) {
        return apiError("PROVIDER_UNAVAILABLE", "Guardian email verification is not enabled.", 503);
      }
      if (gChannel === "SMS" && !caps.smsAuthActive) {
        return apiError("PROVIDER_UNAVAILABLE", "Guardian SMS verification is not enabled.", 503);
      }
    }
    if (!validGDest || !otpRe.test(gOtp) || gDest === destination || (bothRequired && gDest === secondDest)) {
      return apiError(
        "PARENTAL_CONSENT_REQUIRED",
        `Minor student requires a separate parent/guardian ${gChannel === "EMAIL" ? "email" : "mobile"} and ${caps.otpLength}-digit PARENTAL_CONSENT OTP.`,
        400
      );
    }
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    const expectedDemo = "12345678".slice(0, caps.otpLength);
    if (otpCode !== expectedDemo || (isMinor && purpose === "LEAD_SUBMIT" && gOtp !== expectedDemo)) {
      return apiError("OTP_INVALID", `In demo mode, use OTP ${expectedDemo}.`, 400);
    }
    const role: UserRole = purpose === "REGISTRATION" ? "TUTOR" : "STUDENT";
    const { token } = signJwt({
      userId: `usr_demo_${destination.slice(-4)}`,
      role,
      mobile: destination,
      sessionId: uuidv7(),
      expiryHours: caps.sessionExpiryHours,
    });
    // Never return raw session JWT in browser JSON response (HttpOnly cookie only).
    const res = NextResponse.json({ user_id: `usr_demo_${destination.slice(-4)}`, role, channel, source: "demo" });
    res.cookies.set("gk_jwt", token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: caps.sessionExpiryHours * 3600,
    });
    return res;
  }

  if (await isMobileAbuseBlocked(destination)) {
    return apiError("OTP_RATE_LIMIT_EXCEEDED", "Verification temporarily blocked due to repeated failed attempts.", 429);
  }
  if (bothRequired && (await isMobileAbuseBlocked(secondDest))) {
    return apiError("OTP_RATE_LIMIT_EXCEEDED", "Secondary verification temporarily blocked due to repeated failed attempts.", 429);
  }
  if (isMinor && purpose === "LEAD_SUBMIT" && (await isMobileAbuseBlocked(gDest))) {
    return apiError("OTP_RATE_LIMIT_EXCEEDED", "Guardian verification temporarily blocked due to repeated failed attempts.", 429);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [otpRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, otp_hash, salt, attempt_count, expires_at,
              IF(expires_at <= NOW(3), 1, 0) AS is_expired
       FROM otp_verifications
       WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
         AND purpose = ? AND verified = 0
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [channel, destination, destination, purpose]
    );
    if (otpRows.length === 0) {
      await conn.rollback();
      return apiError("OTP_NOT_FOUND", "No pending verification code found.", 400);
    }
    const rec = otpRows[0];
    if (Number(rec.is_expired) === 1) {
      await conn.rollback();
      return apiError("OTP_EXPIRED", "Verification code has expired.", 400);
    }
    if (Number(rec.attempt_count) >= caps.otpMaxAttempts) {
      await conn.rollback();
      return apiError("OTP_MAX_ATTEMPTS_REACHED", "Maximum verification attempts reached.", 400);
    }
    if (!safeEqual(hashOtpKeyed(otpCode, rec.salt), rec.otp_hash)) {
      const nextAttempts = Number(rec.attempt_count) + 1;
      const exhausted = nextAttempts >= caps.otpMaxAttempts;
      await conn.query(
        "UPDATE otp_verifications SET attempt_count = ?, expires_at = IF(? = 1, NOW(3), expires_at) WHERE id = ?",
        [nextAttempts, exhausted ? 1 : 0, rec.id]
      );
      await conn.commit();
      if (exhausted) {
        await checkOtpFailureStreak(destination);
        return apiError(
          "OTP_MAX_ATTEMPTS_REACHED",
          "Maximum verification attempts reached. This code is invalidated; please request a new code.",
          400
        );
      }
      return apiError("OTP_INVALID", "The verification code is incorrect.", 400);
    }

    if (bothRequired) {
      const [sRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, otp_hash, salt, attempt_count,
                IF(expires_at <= NOW(3), 1, 0) AS is_expired
         FROM otp_verifications
         WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
           AND purpose = ? AND verified = 0
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [secondChannel, secondDest, secondDest, purpose]
      );
      if (sRows.length === 0) {
        await conn.rollback();
        return apiError("DUAL_VERIFICATION_REQUIRED", `No pending ${secondChannel} verification code found.`, 400);
      }
      const sRec = sRows[0];
      if (Number(sRec.is_expired) === 1 || Number(sRec.attempt_count) >= caps.otpMaxAttempts) {
        await conn.rollback();
        return apiError("OTP_EXPIRED", `Secondary ${secondChannel} verification code expired or exhausted.`, 400);
      }
      if (!safeEqual(hashOtpKeyed(secondOtp, sRec.salt), sRec.otp_hash)) {
        const nextS = Number(sRec.attempt_count) + 1;
        const sExhausted = nextS >= caps.otpMaxAttempts;
        await conn.query(
          "UPDATE otp_verifications SET attempt_count = ?, expires_at = IF(? = 1, NOW(3), expires_at) WHERE id = ?",
          [nextS, sExhausted ? 1 : 0, sRec.id]
        );
        await conn.commit();
        if (sExhausted) {
          await checkOtpFailureStreak(secondDest);
          return apiError(
            "OTP_MAX_ATTEMPTS_REACHED",
            `Maximum attempts reached on ${secondChannel} code. Please request a new code.`,
            400
          );
        }
        return apiError("OTP_INVALID", `Secondary ${secondChannel} verification code is incorrect.`, 400);
      }
      await conn.query(
        `UPDATE otp_verifications
         SET verified = 1, expires_at = NOW(3)
         WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
           AND purpose = ? AND verified = 0 AND (id = ? OR attempt_count < ?)`,
        [secondChannel, secondDest, secondDest, purpose, sRec.id, caps.otpMaxAttempts]
      );
    }

    let parentalConsent = false;
    let parentalMobileHash: string | null = null;
    if (isMinor && purpose === "LEAD_SUBMIT") {
      const [gRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, otp_hash, salt, attempt_count, expires_at,
                IF(expires_at <= NOW(3), 1, 0) AS is_expired
         FROM otp_verifications
         WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
           AND purpose = 'PARENTAL_CONSENT' AND verified = 0
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [gChannel, gDest, gDest]
      );
      if (gRows.length === 0) {
        await conn.rollback();
        return apiError("PARENTAL_CONSENT_REQUIRED", "No pending guardian verification code found.", 400);
      }
      const gRec = gRows[0];
      if (Number(gRec.is_expired) === 1) {
        await conn.rollback();
        return apiError("OTP_EXPIRED", "Guardian verification code has expired.", 400);
      }
      if (Number(gRec.attempt_count) >= caps.otpMaxAttempts) {
        await conn.rollback();
        return apiError("OTP_MAX_ATTEMPTS_REACHED", "Max attempts reached on guardian OTP.", 400);
      }
      if (!safeEqual(hashOtpKeyed(gOtp, gRec.salt), gRec.otp_hash)) {
        const nextGAttempts = Number(gRec.attempt_count) + 1;
        const gExhausted = nextGAttempts >= caps.otpMaxAttempts;
        await conn.query(
          "UPDATE otp_verifications SET attempt_count = ?, expires_at = IF(? = 1, NOW(3), expires_at) WHERE id = ?",
          [nextGAttempts, gExhausted ? 1 : 0, gRec.id]
        );
        await conn.commit();
        if (gExhausted) {
          await checkOtpFailureStreak(gDest);
          return apiError(
            "OTP_MAX_ATTEMPTS_REACHED",
            "Max attempts reached on guardian OTP. Please request a new code.",
            400
          );
        }
        return apiError("OTP_INVALID", "Guardian verification code is incorrect.", 400);
      }
      await conn.query(
        `UPDATE otp_verifications
         SET verified = 1, expires_at = NOW(3)
         WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
           AND purpose = 'PARENTAL_CONSENT' AND verified = 0 AND (id = ? OR attempt_count < ?)`,
        [gChannel, gDest, gDest, gRec.id, caps.otpMaxAttempts]
      );
      parentalConsent = true;
      parentalMobileHash = hmacKeyedHash(gDest);
    }

    // Mark consumed & stale unverified OTPs verified+expired (kept strictly for 1h hourly limit;
    // otp_cleanup hard-deletes rows once created_at < NOW(3) - 1 HOUR).
    await conn.query(
      `UPDATE otp_verifications
       SET verified = 1, expires_at = NOW(3)
       WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
         AND purpose = ? AND verified = 0 AND (id = ? OR attempt_count < ?)`,
      [channel, destination, destination, purpose, rec.id, caps.otpMaxAttempts]
    );

    // Find or create user by verified channel identifier
    const [users] =
      channel === "EMAIL"
        ? await conn.query<RowDataPacket[]>(
            "SELECT id, role, account_status, mobile, email FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1",
            [destination]
          )
        : await conn.query<RowDataPacket[]>(
            "SELECT id, role, account_status, mobile, email FROM users WHERE mobile = ? AND deleted_at IS NULL LIMIT 1",
            [destination]
          );

    let userId: string;
    let role: UserRole;
    let isNewAccount = false;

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
      if (channel === "EMAIL") {
        await conn.query("UPDATE users SET last_login_at = NOW(3), email_verified = 1 WHERE id = ?", [userId]);
      } else {
        await conn.query("UPDATE users SET last_login_at = NOW(3), mobile_verified = 1 WHERE id = ?", [userId]);
      }
      if (bothRequired) {
        const storedSecond =
          secondChannel === "EMAIL"
            ? users[0].email ? String(users[0].email).trim().toLowerCase() : null
            : users[0].mobile ? String(users[0].mobile).trim() : null;
        if (storedSecond && storedSecond !== secondDest) {
          await conn.rollback();
          return apiError(
            "IDENTITY_MISMATCH",
            `The supplied ${secondChannel === "EMAIL" ? "email address" : "mobile number"} does not match this account.`,
            403
          );
        }
        if (secondChannel === "EMAIL") {
          await conn.query("UPDATE users SET email = COALESCE(email, ?), email_verified = 1 WHERE id = ?", [cleanEmail, userId]);
        } else {
          await conn.query("UPDATE users SET mobile = COALESCE(mobile, ?), mobile_verified = 1 WHERE id = ?", [cleanMobile, userId]);
        }
      }
      if (role === "TUTOR") {
        await conn.query("UPDATE tutor_profiles SET is_inactive = 0, last_login_at = NOW(3) WHERE user_id = ?", [userId]);
      }
    } else if (purpose === "LOGIN") {
      await conn.rollback();
      return apiError("ACCOUNT_NOT_FOUND", `No account registered for this ${channel === "EMAIL" ? "email" : "mobile number"}.`, 404);
    } else {
      if (purpose === "REGISTRATION") {
        const ipFraud = await checkTutorRegistrationIpFraud(ip);
        if (ipFraud.blocked) {
          await conn.rollback();
          return apiError("RATE_LIMIT_EXCEEDED", "Too many tutor registrations from this IP within 24 hours.", 429);
        }
      }
      isNewAccount = true;
      userId = uuidv7();
      role = purpose === "REGISTRATION" ? "TUTOR" : "STUDENT";
      await conn.query(
        `INSERT INTO users (id, mobile, mobile_verified, email, email_verified, role, account_status, full_name, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(3))`,
        [
          userId,
          channel === "SMS" || bothRequired ? cleanMobile : null,
          channel === "SMS" || bothRequired ? 1 : 0,
          channel === "EMAIL" || bothRequired ? cleanEmail : null,
          channel === "EMAIL" || bothRequired ? 1 : 0,
          role,
          role === "TUTOR" ? "PENDING" : "ACTIVE",
          cleanFullName,
        ]
      );
      if (role === "TUTOR") {
        await conn.query("INSERT INTO tutor_profiles (id, user_id, last_login_at) VALUES (?, ?, NOW(3))", [uuidv7(), userId]);
      } else {
        await conn.query("INSERT INTO student_profiles (id, user_id, full_name) VALUES (?, ?, ?)", [uuidv7(), userId, cleanFullName]);
      }
    }

    if (isStudentFlow && body.consent_accepted) {
      await conn.query(
        `INSERT INTO consent_logs (id, user_id, consent_version, purpose, ip_address, parental_consent, parental_mobile_hash)
         VALUES (?, ?, 'v30.2', ?, ?, ?, ?)`,
        [uuidv7(), userId, purpose, getClientIp(req), parentalConsent ? 1 : 0, parentalMobileHash]
      );
    }

    const sessionId = uuidv7();
    const { token, tokenHash, expiresAt } = signJwt({
      userId,
      role,
      mobile: destination,
      sessionId,
      expiryHours: caps.sessionExpiryHours,
    });
    await conn.query(
      `INSERT INTO sessions (id, user_id, token_hash, ip_address, user_agent, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sessionId, userId, tokenHash, getClientIp(req), (req.headers.get("user-agent") || "").slice(0, 255) || null, expiresAt]
    );

    await conn.commit();

    await writeAuditLog({
      actorId: userId,
      action: isNewAccount ? "AUTH_REGISTERED" : "AUTH_LOGIN",
      entityType: "users",
      entityId: userId,
      newValue: { purpose, role, channel },
      ipAddress: getClientIp(req),
    });

    // Session JWT is delivered strictly via HttpOnly cookie (never echoed in JSON body).
    const res = NextResponse.json({ user_id: userId, role, channel, source: "mysql" });
    res.cookies.set("gk_jwt", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: caps.sessionExpiryHours * 3600,
    });
    return res;
  } catch (err) {
    await conn.rollback();
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      return apiError("CONFLICT", "That email or mobile number is already linked to another account.", 409);
    }
    console.error("[AUTH:OTP_VERIFY_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Verification failed. Please try again.", 500);
  } finally {
    conn.release();
  }
}
