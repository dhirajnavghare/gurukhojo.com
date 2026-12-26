import nodemailer from "nodemailer";
import { sendEmail, sendSms, isSmtpConfigured } from "@/lib/server/integrations";
import type { AuthChannel, ProviderKey } from "@/lib/config-schema";
import { withProviderRetry, type DeliveryResult } from "./provider-retry";

export { withProviderRetry, type DeliveryResult };

export interface NotificationProvider {
  send(params: { to: string; subject?: string; message: string; html?: string; otp?: string }): Promise<DeliveryResult>;
}

export const smtpEmailProvider: NotificationProvider = {
  async send({ to, subject, message, html }) {
    if (!isSmtpConfigured()) {
      return { delivered: false, provider: "smtp", error: "SMTP not configured" };
    }
    const res = await sendEmail({
      to,
      subject: subject || "GuruKhojo Notification",
      text: message,
      ...(html ? { html } : {}),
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
    const safeOtp = params.otpCode.replace(/\D/g, "");
    const html = [
      `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e7e0d8;border-radius:12px;background:#ffffff;color:#1c1917;">`,
      `<p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#b84400;letter-spacing:0.04em;">GURUKHOJO</p>`,
      `<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;">Your verification code</h1>`,
      `<p style="margin:0 0 16px;font-size:14px;color:#44403c;">Use the one-time code below to continue. It expires in <strong>${minutes} minute${minutes === 1 ? "" : "s"}</strong>.</p>`,
      `<div style="margin:0 0 16px;padding:16px;border-radius:8px;background:#fdfaf7;border:1px solid #e7e0d8;text-align:center;font-size:28px;font-weight:700;letter-spacing:0.35em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#1c1917;">${safeOtp}</div>`,
      `<p style="margin:0;font-size:12px;color:#78716c;">Do not share this code with anyone. If you did not request it, you can safely ignore this email.</p>`,
      `</div>`,
    ].join("");
    return withProviderRetry(() =>
      smtpEmailProvider.send({
        to: params.destination,
        subject: "Your GuruKhojo Verification Code",
        message: `Your GuruKhojo verification code is ${safeOtp}. It expires in ${minutes} minute(s). Do not share this code with anyone.`,
        html,
        otp: safeOtp,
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
