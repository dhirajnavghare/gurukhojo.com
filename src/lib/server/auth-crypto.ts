import crypto from "node:crypto";
import type { UserRole } from "../types";

export const VALID_ROLES = new Set<UserRole>([
  "PUBLIC",
  "STUDENT",
  "TUTOR",
  "AGENCY_ADMIN",
  "STAFF",
  "MAIN_ADMIN",
]);

export function b64urlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

export function b64urlDecode(input: string): string {
  const pad = "=".repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64").toString("utf8");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hmacSha256Hex(value: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}

export function hashOtp(otp: string, salt: string, secret?: string): string {
  const payload = `${otp}||${salt}`;
  return secret ? hmacSha256Hex(payload, secret) : sha256Hex(payload);
}

export function generateOtpCode(length = 6): string {
  const digits = Math.min(8, Math.max(4, Math.round(length)));
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

export function generateSalt(): string {
  return crypto.randomBytes(16).toString("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Validate safe relative post-login redirect paths (blocks open redirects). */
export function sanitizeRedirectPath(nextPath: string | null | undefined, fallback = "/"): string {
  if (!nextPath) return fallback;
  if (!nextPath.startsWith("/") || nextPath.startsWith("//") || nextPath.includes("\\")) {
    return fallback;
  }
  return nextPath;
}
