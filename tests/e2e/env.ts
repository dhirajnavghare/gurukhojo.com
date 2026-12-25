import crypto from "node:crypto";

export type QaRole = "STUDENT" | "TUTOR" | "AGENCY_ADMIN" | "STAFF" | "MAIN_ADMIN";

export const QA_BASE_URL = (process.env.QA_BASE_URL || "https://qa.gurukhojo.com").replace(/\/$/, "");
export const QA_RUN_ID =
  process.env.QA_RUN_ID ||
  `QA_${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}_${crypto.randomBytes(2).toString("hex")}`;

export function isProductionUrl(urlStr: string = QA_BASE_URL): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return host === "gurukhojo.com" || host === "www.gurukhojo.com" || process.env.QA_ENV === "production";
  } catch {
    return true; // Fail closed: treat unknown URLs as production (read-only)
  }
}

export function isStagingWriteEnabled(): boolean {
  if (isProductionUrl(QA_BASE_URL)) return false;
  return process.env.QA_ALLOW_STAGING_WRITES === "true";
}

export function getRoleJwt(role: QaRole): string | null {
  const key = `QA_${role}_JWT`;
  const val = process.env[key]?.trim();
  return val && val.split(".").length === 3 ? val : null;
}

export function getCookieOptionsForBase(token: string, urlStr: string = QA_BASE_URL) {
  const u = new URL(urlStr);
  return {
    name: "gk_jwt",
    value: token,
    domain: u.hostname,
    path: "/",
    httpOnly: true,
    sameSite: "Lax" as const,
    secure: u.protocol === "https:",
  };
}

/** Scrub PII, tokens, emails, phone numbers, and Aadhaar-like digits from logs/reports. */
export function scrubPii(input: string): string {
  return input
    .replace(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]")
    .replace(/\b(\+?91[\s-]?)?[6-9]\d{9}\b/g, "[REDACTED_MOBILE]")
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, "[REDACTED_ID]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]");
}
