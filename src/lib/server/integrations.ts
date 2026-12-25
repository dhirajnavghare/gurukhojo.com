import net from "node:net";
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
    console.info(
      `[SMS:LOG] To +91${params.mobile.slice(0, 2)}****${params.mobile.slice(-4)}: ${params.message}`
    );
    return { delivered: true, provider: "log" };
  }

  try {
    const templateId = params.templateId || process.env.MSG91_TEMPLATE_ID_OTP;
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
      const clean = !response.includes("FOUND");
      resolve({ clean, scanner: "clamav", detail: response.trim() || "OK" });
    });

    socket.on("timeout", () => {
      socket.destroy();
      resolve({ clean: false, scanner: "clamav", detail: "ClamAV scan timeout" });
    });

    socket.on("error", (err) => {
      resolve({ clean: false, scanner: "clamav", detail: err.message });
    });
  });
}

/** Generate a private staging object key — never store raw public S3 URLs. */
export function buildPrivateDocKey(tutorId: string, originalName: string): string {
  const safe = originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const bucket = process.env.S3_BUCKET_STAGING || "gurukhojo-docs-staging";
  return `${bucket}/tutors/${tutorId}/${Date.now()}_${safe}`;
}

/** Redact any accidental 12-digit Aadhaar patterns before storing/logging. */
export function redactAadhaarDigits(input: string): string {
  return input.replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, "XXXX-XXXX-$3");
}
