import crypto from "node:crypto";
import net from "node:net";
import nodemailer from "nodemailer";
import { GSTIN_REGEX } from "@/lib/types";

export function isValidGstin(value: string): boolean {
  return GSTIN_REGEX.test(value.trim().toUpperCase());
}

/**
 * Send OTP or transactional SMS via MSG91 when MSG91_AUTH_KEY is configured.
 * Otherwise logs a safe masked delivery notice (never logging raw Aadhaar).
 */
export async function sendSms(params: {
  mobile: string;
  message: string;
  templateId?: string;
  otp?: string;
}): Promise<{ delivered: boolean; provider: "msg91" | "log" }> {
  const authKey = process.env.MSG91_AUTH_KEY;
  if (!authKey) {
    // Never log message body (may contain OTP or one-time setup token) or claim delivery succeeded.
    console.info(
      `[SMS:SKIPPED] Provider unconfigured for +91${params.mobile.slice(0, 2)}****${params.mobile.slice(-4)}`
    );
    return { delivered: false, provider: "log" };
  }

  try {
    const templateId = params.templateId;
    if (!templateId) {
      console.info(
        `[SMS:SKIPPED] Missing DLT template ID for +91${params.mobile.slice(0, 2)}****${params.mobile.slice(-4)}`
      );
      return { delivered: false, provider: "log" };
    }
    const res = await fetch("https://control.msg91.com/api/v5/flow/", {
      method: "POST",
      signal: AbortSignal.timeout(5000), // Fail fast in 5s to protect shared Node worker slots
      headers: {
        authkey: authKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        template_id: templateId,
        recipients: [
          {
            mobiles: `91${params.mobile.replace(/\D/g, "")}`,
            ...(params.otp ? { otp: params.otp } : {}),
            message: params.message,
          },
        ],
      }),
    });
    return { delivered: res.ok, provider: "msg91" };
  } catch (err) {
    console.error("[SMS:MSG91_ERROR]", err instanceof Error ? err.message : err);
    return { delivered: false, provider: "msg91" };
  }
}

/**
 * Scan uploaded file buffer via ClamAV TCP daemon (CLAMAV_HOST:CLAMAV_PORT).
 * Falls back to clean status in environments without a running clamd daemon.
 */
export async function scanBufferWithClamAV(
  buffer: Buffer
): Promise<{ clean: boolean; scanner: "clamav" | "skipped"; detail: string }> {
  const host = process.env.CLAMAV_HOST;
  const port = Number(process.env.CLAMAV_PORT || 3310);
  if (!host) {
    return {
      clean: true,
      scanner: "skipped",
      detail: "CLAMAV_HOST not configured — staging upload flagged for review",
    };
  }

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let response = "";
    let settled = false;
    const done = (res: { clean: boolean; scanner: "clamav"; detail: string }) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };
    socket.setTimeout(15000);

    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      const chunk = Buffer.alloc(4);
      chunk.writeUInt32BE(buffer.length, 0);
      socket.write(chunk);
      socket.write(buffer);
      const end = Buffer.alloc(4);
      end.writeUInt32BE(0, 0);
      socket.write(end);
    });

    socket.on("data", (data) => {
      response += data.toString("utf8");
    });

    socket.on("end", () => {
      const trimmed = response.replace(/\0/g, "").trim();
      const clean = /^stream:\s*OK$/i.test(trimmed);
      done({ clean, scanner: "clamav", detail: trimmed || "Empty ClamAV response" });
    });

    socket.on("close", () => {
      const trimmed = response.replace(/\0/g, "").trim();
      const clean = /^stream:\s*OK$/i.test(trimmed);
      done({ clean, scanner: "clamav", detail: trimmed || "ClamAV connection closed without OK" });
    });

    socket.on("timeout", () => {
      socket.destroy();
      done({ clean: false, scanner: "clamav", detail: "ClamAV scan timeout" });
    });

    socket.on("error", (err) => {
      done({ clean: false, scanner: "clamav", detail: err.message });
    });
  });
}

/** Generate a private staging object key — never store raw public S3 URLs. */
export function buildPrivateDocKey(tutorId: string, originalName: string): string {
  const safe = originalName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.{2,}/g, ".").slice(0, 80) || "file";
  const bucket = process.env.S3_BUCKET_STAGING || "gurukhojo-docs-staging";
  return `${bucket}/tutors/${tutorId}/${Date.now()}_${crypto.randomBytes(4).toString("hex")}_${safe}`;
}

/** Redact any accidental 12-digit Aadhaar patterns before storing/logging. */
export function redactAadhaarDigits(input: string): string {
  return input.replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, "XXXX-XXXX-$3");
}

/** Check whether optional Hostinger / generic SMTP email env vars are configured. */
export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD
  );
}

/**
 * Send transactional email via Hostinger SMTP (e.g. smtp.hostinger.com:465 SSL)
 * when SMTP_HOST, SMTP_USER, and SMTP_PASSWORD are set.
 * Fully optional — logs a masked notice without throwing when unconfigured.
 */
export async function sendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<{ delivered: boolean; provider: "smtp" | "log" }> {
  if (!isSmtpConfigured()) {
    const [local, domain] = params.to.split("@");
    const masked = local && domain ? `${local.slice(0, 2)}***@${domain}` : "***";
    // Never claim email delivery succeeded when SMTP is unconfigured.
    console.info(`[EMAIL:SKIPPED] SMTP unconfigured for ${masked} | Subject: ${params.subject}`);
    return { delivered: false, provider: "log" };
  }

  try {
    const rawPort = Number(process.env.SMTP_PORT || 465);
    const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 465;
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port === 587 || (process.env.NODE_ENV === "production" && port !== 465),
      disableFileAccess: true,
      disableUrlAccess: true,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASSWORD,
      },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 5000,
    });

    const rawFrom = process.env.SMTP_FROM || process.env.SMTP_USER || "";
    const fromHeader = rawFrom.includes("<") ? rawFrom : `GuruKhojo <${rawFrom}>`;
    await transporter.sendMail({
      from: fromHeader,
      to: params.to,
      subject: params.subject,
      text: params.text,
      ...(params.html ? { html: params.html } : {}),
    });
    return { delivered: true, provider: "smtp" };
  } catch (err) {
    console.error("[EMAIL:SMTP_ERROR]", err instanceof Error ? err.message : err);
    return { delivered: false, provider: "smtp" };
  }
}
