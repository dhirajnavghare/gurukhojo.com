import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  generateOtpCode,
  generateSalt,
  getClientIp,
  hashOtpKeyed,
  isDemoModeAllowed,
  isSameOriginRequest,
  sha256Hex,
} from "@/lib/server/auth";
import { readBoundedJson } from "@/lib/server/request-guards";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { checkRateLimit } from "@/lib/server/rate-limit";
import {
  checkOtpFailureStreak,
  checkTutorRegistrationIpFraud,
  isMobileAbuseBlocked,
  recordAbuseFlag,
} from "@/lib/server/fraud";
import { deliverOtp } from "@/lib/server/providers";
import { recordOtpDelivery } from "@/lib/server/metrics";
import type { AuthChannel } from "@/lib/config-schema";

const VALID_PURPOSES = new Set([
  "REGISTRATION",
  "LOGIN",
  "LEAD_SUBMIT",
  "PARENTAL_CONSENT",
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin OTP request rejected.", 403);
  }
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`otp_ip:${ip}`, 20, 60 * 60 * 1000);
  if (!rl.allowed) {
    return apiError(
      "OTP_RATE_LIMIT_EXCEEDED",
      `Too many OTP requests from this network. Retry in ${rl.retryAfterSecs}s.`,
      429
    );
  }

  const parsed = await readBoundedJson<{
    mobile?: string;
    email?: string;
    channel?: string;
    purpose?: string;
  }>(req);
  if ("error" in parsed) return parsed.error;
  const body = parsed.data;
  const purpose = typeof body.purpose === "string" ? body.purpose : "";
  if (!VALID_PURPOSES.has(purpose)) {
    return apiError("VALIDATION_ERROR", "Invalid OTP purpose.", 400);
  }

  const bundle = await getRuntimeConfig();
  const caps = bundle.capabilities;

  // Fail closed when no verification provider is active (never bypass auth!)
  if (caps.effectiveAuthMode === "DISABLED" && !isDemoModeAllowed()) {
    return apiError(
      "AUTH_UNAVAILABLE",
      caps.authUnavailableReason || "Verification services are temporarily unavailable.",
      503
    );
  }
  if (purpose === "REGISTRATION" && !caps.features.tutor_registration.effective && !isDemoModeAllowed()) {
    return apiError(
      "FEATURE_DISABLED",
      caps.features.tutor_registration.reason || "Tutor registration is currently disabled.",
      503
    );
  }
  if (purpose === "LEAD_SUBMIT" && (!caps.features.student_registration.effective || !caps.features.lead_generation.effective) && !isDemoModeAllowed()) {
    return apiError(
      "FEATURE_DISABLED",
      caps.features.lead_generation.reason || caps.features.student_registration.reason || "Student verification is currently disabled.",
      503
    );
  }
  if (purpose === "PARENTAL_CONSENT" && !caps.features.student_registration.effective && !caps.features.tutor_registration.effective && !isDemoModeAllowed()) {
    return apiError(
      "FEATURE_DISABLED",
      "Verification for minor consent is currently disabled.",
      503
    );
  }

  const cleanMobile = typeof body.mobile === "string" ? body.mobile.replace(/\D/g, "") : "";
  const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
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

  const destination = channel === "EMAIL" ? cleanEmail : cleanMobile;
  if (channel === "EMAIL" && !EMAIL_RE.test(destination)) {
    return apiError("VALIDATION_ERROR", "Enter a valid email address.", 400);
  }
  if (channel === "SMS" && !/^[6-9]\d{9}$/.test(destination)) {
    return apiError("VALIDATION_ERROR", "Enter a valid 10-digit Indian mobile number.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    return NextResponse.json({
      message: `Demo OTP sent via ${channel} (use ${"12345678".slice(0, caps.otpLength)})`,
      otp_id: `demo-otp-${uuidv7()}`,
      channel,
      otp_length: caps.otpLength,
      ttl_seconds: caps.otpTtlSeconds,
      resend_cooldown_secs: caps.otpResendCooldownSecs,
      source: "demo",
    });
  }

  // Enforce temporary abuse lockout across both SMS and EMAIL OTP channels (§16.7, §18.6)
  if ((await isMobileAbuseBlocked(destination)) || (await checkOtpFailureStreak(destination)).blocked) {
    return apiError(
      "OTP_RATE_LIMIT_EXCEEDED",
      "OTP requests temporarily blocked due to repeated failed attempts. Retry after 1 hour.",
      429
    );
  }
  if (purpose === "REGISTRATION") {
    const ipFraud = await checkTutorRegistrationIpFraud(ip);
    if (ipFraud.blocked) {
      return apiError(
        "RATE_LIMIT_EXCEEDED",
        "Too many tutor registrations from this IP within 24 hours.",
        429
      );
    }
  }

  // Serialize cooldown + hourly limit + insert per destination to prevent TOCTOU races.
  // Hash lock name so long email prefixes cannot collide and raw PII never enters MySQL lock metadata.
  const lockName = `gk_otp_${sha256Hex(`${channel}:${destination}`).slice(0, 32)}`;
  const conn = await pool.getConnection();
  const otpCode = generateOtpCode(caps.otpLength);
  const salt = generateSalt();
  const otpHash = hashOtpKeyed(otpCode, salt);
  const otpId = uuidv7();
  let lockAcquired = false;
  try {
    const [lockRows] = await conn.query<RowDataPacket[]>("SELECT GET_LOCK(?, 5) AS acquired", [lockName]);
    lockAcquired = Number(lockRows[0]?.acquired ?? 0) === 1;
    if (!lockAcquired) {
      return apiError("OTP_COOLDOWN_ACTIVE", "Another verification request is in progress. Please retry.", 429);
    }

    // Enforce configurable resend cooldown (index-friendly predicate)
    const [recentRows] = await conn.query<RowDataPacket[]>(
      `SELECT created_at FROM otp_verifications
       WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
         AND created_at >= DATE_SUB(NOW(3), INTERVAL ? SECOND)
       ORDER BY created_at DESC LIMIT 1`,
      [channel, destination, destination, caps.otpResendCooldownSecs]
    );
    if (recentRows.length > 0) {
      return apiError(
        "OTP_COOLDOWN_ACTIVE",
        `Please wait ${caps.otpResendCooldownSecs} seconds before requesting another code.`,
        429
      );
    }

    // Enforce configurable hourly limit
    const [rateRows] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM otp_verifications
       WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
         AND created_at >= DATE_SUB(NOW(3), INTERVAL 1 HOUR)`,
      [channel, destination, destination]
    );
    if (Number(rateRows[0]?.cnt ?? 0) >= bundle.config.business.otp_hourly_limit) {
      await recordAbuseFlag({
        entityType: "mobile",
        entityValue: destination,
        reason: "OTP_HOURLY_RATE_LIMIT",
      });
      return apiError(
        "OTP_RATE_LIMIT_EXCEEDED",
        `More than ${bundle.config.business.otp_hourly_limit} OTP requests in 1 hour.`,
        429
      );
    }

    await conn.query(
      `INSERT INTO otp_verifications (id, channel, mobile, destination, otp_hash, salt, purpose, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, DATE_ADD(NOW(3), INTERVAL ? SECOND))`,
      [
        otpId,
        channel,
        channel === "SMS" ? cleanMobile : null,
        destination,
        otpHash,
        salt,
        purpose,
        caps.otpTtlSeconds,
      ]
    );
  } finally {
    if (lockAcquired) {
      await conn.query("SELECT RELEASE_LOCK(?)", [lockName]).catch(() => {});
    }
    conn.release();
  }

  // Real delivery via channel adapter — delete pending OTP & fail closed if provider fails!
  const delivery = await deliverOtp({
    channel,
    destination,
    otpCode,
    ttlSeconds: caps.otpTtlSeconds,
  });
  recordOtpDelivery(delivery.delivered);
  if (!delivery.delivered) {
    await pool.query("DELETE FROM otp_verifications WHERE id = ?", [otpId]).catch(() => {});
    return apiError(
      "PROVIDER_UNAVAILABLE",
      `Could not deliver verification code via ${channel === "EMAIL" ? "email" : "SMS"}. Please try again later.`,
      503
    );
  }

  // Mark older unverified OTPs invalidated (do NOT hard-delete inside the 1h rate-limit window,
  // or COUNT(*) resets on every issuance allowing unlimited SMS/email pumping).
  // otp_cleanup deletes invalidated/expired rows strictly once created_at < NOW(3) - 1 HOUR.
  await pool
    .query(
      `UPDATE otp_verifications
       SET verified = 1, expires_at = NOW(3)
       WHERE channel = ? AND (destination = ? OR (destination IS NULL AND mobile = ?))
         AND purpose = ? AND verified = 0 AND id <> ? AND attempt_count < ?`,
      [channel, destination, destination, purpose, otpId, caps.otpMaxAttempts]
    )
    .catch(() => {});

  return NextResponse.json({
    message: `Verification code sent via ${channel === "EMAIL" ? "email" : "SMS"}.`,
    otp_id: otpId,
    channel,
    otp_length: caps.otpLength,
    ttl_seconds: caps.otpTtlSeconds,
    resend_cooldown_secs: caps.otpResendCooldownSecs,
    source: "mysql",
  });
}
