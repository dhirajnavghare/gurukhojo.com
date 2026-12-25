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
} from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rate-limit";
import {
  checkOtpFailureStreak,
  checkTutorRegistrationIpFraud,
  isMobileAbuseBlocked,
} from "@/lib/server/fraud";
import { sendEmail, sendSms } from "@/lib/server/integrations";

const VALID_PURPOSES = new Set([
  "REGISTRATION",
  "LOGIN",
  "LEAD_SUBMIT",
  "PARENTAL_CONSENT",
]);

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin OTP request rejected.", 403);
  }
  // Fast in-memory IP backpressure before touching MySQL
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`otp_ip:${ip}`, 20, 60 * 60 * 1000);
  if (!rl.allowed) {
    return apiError(
      "OTP_RATE_LIMIT_EXCEEDED",
      `Too many OTP requests from this network. Retry in ${rl.retryAfterSecs}s.`,
      429
    );
  }

  const { mobile, purpose, email } = (await req.json().catch(() => ({}))) as {
    mobile?: string;
    purpose?: string;
    email?: string;
  };
  const cleanMobile = (mobile || "").replace(/\D/g, "");
  if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
    return apiError("VALIDATION_ERROR", "Enter a valid 10-digit Indian mobile number.", 400);
  }
  if (!purpose || !VALID_PURPOSES.has(purpose)) {
    return apiError("VALIDATION_ERROR", "Invalid OTP purpose.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    return NextResponse.json({
      message: `Demo OTP sent to +91 ${cleanMobile} (use 123456)`,
      otp_id: `demo-otp-${uuidv7()}`,
      source: "demo",
    });
  }

  // Fraud rules (§18.6): OTP brute-force streak & 3+ tutor registrations/IP/24h
  if ((await isMobileAbuseBlocked(cleanMobile)) || (await checkOtpFailureStreak(cleanMobile)).blocked) {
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

  // Enforce 5 OTP requests / mobile / hour (Blueprint §2.4, §16.7)
  const [rateRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM otp_verifications
     WHERE mobile = ? AND created_at >= DATE_SUB(NOW(3), INTERVAL 1 HOUR)`,
    [cleanMobile]
  );
  if (Number(rateRows[0]?.cnt ?? 0) >= 5) {
    return apiError(
      "OTP_RATE_LIMIT_EXCEEDED",
      "More than 5 OTP requests from this mobile in 1 hour.",
      429
    );
  }

  const otpCode = generateOtpCode();
  const salt = generateSalt();
  const otpHash = hashOtpKeyed(otpCode, salt);
  const otpId = uuidv7();

  await pool.query(
    `INSERT INTO otp_verifications (id, mobile, otp_hash, salt, purpose, expires_at)
     VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(3), INTERVAL 5 MINUTE))`,
    [otpId, cleanMobile, otpHash, salt, purpose]
  );

  await sendSms({
    mobile: cleanMobile,
    otp: otpCode,
    message: `Your GuruKhojo OTP is ${otpCode}. Valid for 5 minutes.`,
  });

  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    await sendEmail({
      to: email.trim(),
      subject: "Your GuruKhojo Verification Code",
      text: `Your GuruKhojo OTP is ${otpCode}. Valid for 5 minutes. Do not share this code with anyone.`,
    });
  }

  return NextResponse.json({
    message: "OTP sent successfully.",
    otp_id: otpId,
    source: "mysql",
  });
}
