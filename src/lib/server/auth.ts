import crypto from "node:crypto";
import net from "node:net";
import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { getAppEnv } from "@/lib/env";
import type { UserRole } from "@/lib/types";
import {
  VALID_ROLES,
  b64urlDecode,
  b64urlEncode,
  generateOtpCode,
  generateSalt,
  hashOtp,
  hmacSha256Hex,
  maskEmail,
  maskMobile,
  safeEqual,
  sanitizeRedirectPath,
  sha256Hex,
} from "@/lib/server/auth-crypto";

export {
  VALID_ROLES,
  generateOtpCode,
  generateSalt,
  hashOtp,
  hmacSha256Hex,
  maskEmail,
  maskMobile,
  safeEqual,
  sanitizeRedirectPath,
  sha256Hex,
};

export interface JwtClaims {
  sub: string;
  role: UserRole;
  mobile_hash: string;
  jti: string;
  exp: number;
  iat: number;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.startsWith("CHANGE_ME")) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "JWT_SECRET environment variable must be configured with a strong random secret (at least 32 characters) in production."
      );
    }
    return "gurukhojo-local-dev-only-secret-do-not-use-in-prod";
  }
  if (process.env.NODE_ENV === "production" && secret.length < 32) {
    throw new Error(
      "JWT_SECRET environment variable must be at least 32 characters in production."
    );
  }
  return secret;
}
const RAW_JWT_EXPIRY_HOURS = Number(process.env.JWT_EXPIRY_HOURS || 24);
const JWT_EXPIRY_HOURS =
  Number.isFinite(RAW_JWT_EXPIRY_HOURS) && RAW_JWT_EXPIRY_HOURS > 0 && RAW_JWT_EXPIRY_HOURS <= 168
    ? RAW_JWT_EXPIRY_HOURS
    : 24;

let hashSecretFallbackWarned = false;

function getHashSecret(): string {
  const hashSecret = process.env.HASH_SECRET?.trim();
  if (hashSecret && !hashSecret.startsWith("CHANGE_ME")) {
    if (process.env.NODE_ENV === "production" && hashSecret.length < 32) {
      throw new Error("HASH_SECRET environment variable must be at least 32 characters in production.");
    }
    return hashSecret;
  }
  if (process.env.NODE_ENV === "production" && !hashSecretFallbackWarned) {
    hashSecretFallbackWarned = true;
    console.warn("[SECURITY] HASH_SECRET is not set — falling back to JWT_SECRET. Configure a separate 32+ char HASH_SECRET for key separation.");
  }
  return getJwtSecret();
}

/** Keyed HMAC-SHA-256 for low-entropy values (mobile numbers, guardian mobiles). */
export function hmacKeyedHash(value: string): string {
  return hmacSha256Hex(value, getHashSecret());
}

/** Keyed HMAC-SHA-256 OTP hash (prevents offline brute-force if DB leaks). */
export function hashOtpKeyed(otp: string, salt: string): string {
  return hashOtp(otp, salt, getHashSecret());
}

export function signJwt(payload: {
  userId: string;
  role: UserRole;
  mobile: string;
  sessionId: string;
  expiryHours?: number;
}): { token: string; tokenHash: string; expiresAt: Date } {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + (payload.expiryHours ?? JWT_EXPIRY_HOURS) * 3600;
  const header = b64urlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64urlEncode(
    JSON.stringify({
      sub: payload.userId,
      role: payload.role,
      mobile_hash: hmacKeyedHash(payload.mobile),
      jti: payload.sessionId,
      iat: now,
      exp,
    } satisfies JwtClaims)
  );
  const sig = crypto
    .createHmac("sha256", getJwtSecret())
    .update(`${header}.${body}`)
    .digest();
  const token = `${header}.${body}.${b64urlEncode(sig)}`;
  return { token, tokenHash: sha256Hex(token), expiresAt: new Date(exp * 1000) };
}

export function verifyJwt(token: string): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = b64urlEncode(
    crypto.createHmac("sha256", getJwtSecret()).update(`${header}.${body}`).digest()
  );
  if (!safeEqual(sig, expected)) {
    return null;
  }
  try {
    const parsedHeader = JSON.parse(b64urlDecode(header)) as { alg?: unknown; typ?: unknown };
    if (parsedHeader.alg !== "HS256") return null;

    const claims = JSON.parse(b64urlDecode(body)) as Partial<JwtClaims>;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      typeof claims.sub !== "string" ||
      !claims.sub ||
      typeof claims.jti !== "string" ||
      !claims.jti ||
      typeof claims.role !== "string" ||
      !VALID_ROLES.has(claims.role as UserRole) ||
      typeof claims.exp !== "number" ||
      !Number.isFinite(claims.exp) ||
      claims.exp < nowSec ||
      (typeof claims.iat === "number" && claims.iat > nowSec + 300)
    ) {
      return null;
    }
    return claims as JwtClaims;
  } catch {
    return null;
  }
}

export function apiError(
  errorCode: string,
  message: string,
  status: number
): NextResponse {
  return NextResponse.json(
    {
      error_code: errorCode,
      message,
      timestamp: new Date().toISOString(),
      request_id: `req_${uuidv7()}`,
    },
    { status }
  );
}

export function isDemoModeAllowed(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    getAppEnv() === "development" &&
    process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true"
  );
}

/** Public preview fallback is strictly opt-in and never allowed in staging or production. */
export function isMockFallbackAllowed(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    getAppEnv() === "development" &&
    process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true"
  );
}

/** Reject cross-site state-changing browser requests via Fetch Metadata & Origin headers. */
export function isSameOriginRequest(req: NextRequest): boolean {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser / curl / server-to-server
  const host = req.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function getAuthUser(req: NextRequest): Promise<JwtClaims | null> {
  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const cookieToken = req.cookies.get("gk_jwt")?.value ?? null;
  const token = bearer || cookieToken;
  if (!token) return null;

  const claims = verifyJwt(token);
  if (!claims) return null;

  const pool = getMysqlPool();
  if (!pool) {
    // Fail closed in production — never bypass DB session revocation checks!
    return isDemoModeAllowed() ? claims : null;
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT s.id, u.account_status, u.role
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > NOW(3)
       AND u.deleted_at IS NULL
     LIMIT 1`,
    [sha256Hex(token)]
  );
  if (rows.length === 0) return null;
  if (rows[0].account_status === "SUSPENDED" || rows[0].account_status === "DELETED") {
    return null;
  }
  // Force re-auth immediately if a user's role changed after token issuance
  if (rows[0].role !== claims.role) {
    return null;
  }

  // Agency activity heartbeat (non-blocking best-effort, Blueprint §20.2)
  if (claims.role === "AGENCY_ADMIN") {
    pool
      .query(
        "UPDATE agency_profiles SET last_active_at = NOW(3) WHERE user_id = ? AND deleted_at IS NULL",
        [claims.sub]
      )
      .catch(() => {});
  }
  return claims;
}

export async function requireAuth(
  req: NextRequest,
  allowedRoles?: UserRole[]
): Promise<{ user: JwtClaims } | { error: NextResponse }> {
  const user = await getAuthUser(req);
  if (!user) {
    return { error: apiError("UNAUTHORIZED", "Valid session JWT required.", 401) };
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return { error: apiError("FORBIDDEN", "Insufficient role permissions.", 403) };
  }
  return { user };
}

/**
 * Enforce module-level Staff permissions (§13.6).
 * MAIN_ADMIN always passes; STAFF must possess the requested `module_key` in `staff_permissions`.
 */
export async function requireStaffPermission(
  req: NextRequest,
  moduleKey:
    | "DOC_VERIFICATION"
    | "COMPLAINT_MGMT"
    | "STUDENT_LEADS"
    | "TUTOR_LEADS"
    | "FEEDBACK_MGMT"
): Promise<{ user: JwtClaims } | { error: NextResponse }> {
  const auth = await requireAuth(req, ["MAIN_ADMIN", "STAFF"]);
  if ("error" in auth) return auth;
  if (auth.user.role === "MAIN_ADMIN") return auth;

  const pool = getMysqlPool();
  if (!pool) {
    return isDemoModeAllowed()
      ? auth
      : { error: apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503) };
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT module_key FROM staff_permissions WHERE user_id = ? AND module_key = ? LIMIT 1",
    [auth.user.sub, moduleKey]
  );
  if (rows.length === 0) {
    return {
      error: apiError(
        "FORBIDDEN",
        `Missing required staff module permission: ${moduleKey}.`,
        403
      ),
    };
  }
  return auth;
}

export async function hasStaffModulePermission(
  pool: NonNullable<ReturnType<typeof getMysqlPool>>,
  userId: string,
  moduleKey:
    | "DOC_VERIFICATION"
    | "COMPLAINT_MGMT"
    | "STUDENT_LEADS"
    | "TUTOR_LEADS"
    | "FEEDBACK_MGMT"
): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT module_key FROM staff_permissions WHERE user_id = ? AND module_key = ? LIMIT 1",
    [userId, moduleKey]
  );
  return rows.length > 0;
}

/** Return the scoped agency ID if a STAFF user has an `AGENCY:<id>` permission row, else null. */
export async function getAgencyScopeId(
  pool: NonNullable<ReturnType<typeof getMysqlPool>>,
  userId: string
): Promise<string | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT module_key FROM staff_permissions WHERE user_id = ? AND module_key LIKE 'AGENCY:%' LIMIT 1",
    [userId]
  );
  if (rows.length === 0) return null;
  const agencyId = String(rows[0].module_key).slice("AGENCY:".length).trim();
  return agencyId || null;
}

/** Return true if a STAFF user is scoped to an agency (`AGENCY:<id>` permission row). */
export async function isAgencyScopedStaff(
  pool: NonNullable<ReturnType<typeof getMysqlPool>>,
  userId: string
): Promise<boolean> {
  return (await getAgencyScopeId(pool, userId)) !== null;
}

/**
 * Resolve strictly scoped agency ID for AGENCY_ADMIN or agency-affiliated STAFF.
 * Platform-only STAFF (no `AGENCY:<id>` permission) and other roles receive 403.
 */
export async function resolveAgencyScope(
  req: NextRequest
): Promise<
  | { user: JwtClaims; agencyId: string; isAgencyAdmin: boolean }
  | { error: NextResponse }
> {
  const auth = await requireAuth(req, ["AGENCY_ADMIN", "STAFF"]);
  if ("error" in auth) return auth;

  const pool = getMysqlPool();
  if (!pool) {
    return isDemoModeAllowed()
      ? { user: auth.user, agencyId: "demo-agency", isAgencyAdmin: auth.user.role === "AGENCY_ADMIN" }
      : { error: apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503) };
  }

  if (auth.user.role === "AGENCY_ADMIN") {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM agency_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
      [auth.user.sub]
    );
    if (rows.length === 0) {
      return { error: apiError("NOT_FOUND", "Agency profile not found.", 404) };
    }
    return { user: auth.user, agencyId: String(rows[0].id), isAgencyAdmin: true };
  }

  const [permRows] = await pool.query<RowDataPacket[]>(
    "SELECT module_key FROM staff_permissions WHERE user_id = ? AND module_key LIKE 'AGENCY:%' LIMIT 1",
    [auth.user.sub]
  );
  if (permRows.length === 0) {
    return {
      error: apiError("FORBIDDEN", "Staff account is not scoped to an agency.", 403),
    };
  }
  const agencyId = String(permRows[0].module_key).slice("AGENCY:".length).trim();
  if (!agencyId) {
    return { error: apiError("FORBIDDEN", "Invalid agency staff scope.", 403) };
  }
  const [activeAgency] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM agency_profiles WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [agencyId]
  );
  if (activeAgency.length === 0) {
    return { error: apiError("FORBIDDEN", "Assigned agency is no longer active.", 403) };
  }
  return { user: auth.user, agencyId, isAgencyAdmin: false };
}

/** Never pass raw Aadhaar digits into oldValue/newValue (UIDAI §8.2 / §16.1). */
export async function writeAuditLog(params: {
  actorId: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  oldValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  ipAddress?: string | null;
}): Promise<void> {
  const pool = getMysqlPool();
  if (!pool) return;
  try {
    await pool.query(
      `INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, old_value, new_value, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuidv7(),
        params.actorId,
        params.action,
        params.entityType ?? null,
        params.entityId ?? null,
        params.oldValue ? JSON.stringify(params.oldValue) : null,
        params.newValue ? JSON.stringify(params.newValue) : null,
        params.ipAddress ?? null,
      ]
    );
  } catch {
    // non-fatal
  }
}

function normalizeValidIp(candidate: string | null | undefined): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 45) return null;
  return net.isIP(trimmed) !== 0 ? trimmed : null;
}

/**
 * Extract a validated client IP without blindly trusting spoofable proxy headers.
 * Only honors `cf-connecting-ip` when `TRUST_CLOUDFLARE_HEADERS=true` and `x-real-ip`
 * when `TRUST_PROXY_REAL_IP=true`; otherwise reads the edge-appended right-hand entry
 * from `x-forwarded-for` using `TRUSTED_PROXY_HOPS` (default 1).
 */
export function getClientIp(req: NextRequest): string | null {
  if (process.env.TRUST_CLOUDFLARE_HEADERS === "true") {
    const cfIp = normalizeValidIp(req.headers.get("cf-connecting-ip"));
    if (cfIp) return cfIp;
  }
  if (process.env.TRUST_PROXY_REAL_IP === "true") {
    const realIp = normalizeValidIp(req.headers.get("x-real-ip"));
    if (realIp) return realIp;
  }
  const xff = req.headers.get("x-forwarded-for");
  if (!xff) return null;
  const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const hopsRaw = Number(process.env.TRUSTED_PROXY_HOPS || 1);
  const hops = Number.isInteger(hopsRaw) && hopsRaw >= 1 ? hopsRaw : 1;
  return normalizeValidIp(parts[Math.max(0, parts.length - hops)]);
}
