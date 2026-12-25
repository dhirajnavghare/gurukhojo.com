import nodemailer from "nodemailer";
import { sendEmail, sendSms, isSmtpConfigured } from "@/lib/server/integrations";
import type { AuthChannel, ProviderKey } from "@/lib/config-schema";
import { withProviderRetry, type DeliveryResult } from "./provider-retry";

export { withProviderRetry, type DeliveryResult };

export interface NotificationProvider {
  send(params: { to: string; subject?: string; message: string; otp?: string }): Promise<DeliveryResult>;
}

export const smtpEmailProvider: NotificationProvider = {
  async send({ to, subject, message }) {
    if (!isSmtpConfigured()) {
      return { delivered: false, provider: "smtp", error: "SMTP not configured" };
    }
    const res = await sendEmail({
      to,
      subject: subject || "GuruKhojo Notification",
      text: message,
    });
    return {
      delivered: res.delivered,
      provider: res.provider,
      ...(res.delivered ? {} : { error: "SMTP delivery failed" }),
    };
  },
};

export const msg91SmsProvider: NotificationProvider = {
  async send({ to, message, otp }) {
    if (!process.env.MSG91_AUTH_KEY) {
      return { delivered: false, provider: "msg91", error: "MSG91 not configured" };
    }
    const res = await sendSms({ mobile: to, message, otp });
    return {
      delivered: res.delivered,
      provider: res.provider,
      ...(res.delivered ? {} : { error: "MSG91 delivery failed" }),
    };
  },
};

/** Deliver an OTP through the resolved channel adapter — fails closed if provider unavailable. */
export async function deliverOtp(params: {
  channel: AuthChannel;
  destination: string;
  otpCode: string;
  ttlSeconds: number;
}): Promise<DeliveryResult> {
  const minutes = Math.max(1, Math.round(params.ttlSeconds / 60));
  if (params.channel === "EMAIL") {
    return withProviderRetry(() =>
      smtpEmailProvider.send({
        to: params.destination,
        subject: "Your GuruKhojo Verification Code",
        message: `Your GuruKhojo verification code is ${params.otpCode}. It expires in ${minutes} minute(s). Do not share this code with anyone.`,
        otp: params.otpCode,
      })
    );
  }
  return withProviderRetry(() =>
    msg91SmsProvider.send({
      to: params.destination,
      message: `Your GuruKhojo OTP is ${params.otpCode}. Valid for ${minutes} minute(s).`,
      otp: params.otpCode,
    })
  );
}

/**
 * Safe admin diagnostic check for provider connectivity.
 * Never prints secrets, never emails or texts real users.
 */
export async function testProviderHealth(key: ProviderKey): Promise<{
  ok: boolean;
  provider: ProviderKey;
  detail: string;
}> {
  if (key === "email") {
    if (!isSmtpConfigured()) {
      return { ok: false, provider: key, detail: "SMTP_HOST / SMTP_USER / SMTP_PASSWORD not set." };
    }
    try {
      const port = Number(process.env.SMTP_PORT || 465);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 5000,
      });
      await transporter.verify();
      return { ok: true, provider: key, detail: "SMTP handshake verified successfully." };
    } catch (err) {
      return {
        ok: false,
        provider: key,
        detail: `SMTP verify failed: ${err instanceof Error ? err.message.slice(0, 120) : "unknown error"}`,
      };
    }
  }
  if (key === "sms") {
    return process.env.MSG91_AUTH_KEY
      ? { ok: true, provider: key, detail: "MSG91 credentials present (live SMS test skipped to prevent charges/spam)." }
      : { ok: false, provider: key, detail: "MSG91_AUTH_KEY not configured." };
  }
  if (key === "clamav") {
    return process.env.CLAMAV_HOST
      ? { ok: true, provider: key, detail: "CLAMAV_HOST configured." }
      : { ok: false, provider: key, detail: "CLAMAV_HOST not set (optional)." };
  }
  if (key === "storage") {
    return {
      ok: true,
      provider: key,
      detail:
        process.env.S3_BUCKET_STAGING && process.env.S3_BUCKET_PERMANENT
          ? "S3 bucket configuration present."
          : "Local private storage directory active (outside public/).",
    };
  }
  return {
    ok: false,
    provider: key,
    detail: `Optional provider "${key}" is not configured.`,
  };
}
