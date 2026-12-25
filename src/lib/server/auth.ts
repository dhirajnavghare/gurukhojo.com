import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import type { UserRole } from "@/lib/types";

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
        "JWT_SECRET environment variable must be configured with a strong random secret in production."
      );
    }
    return "gurukhojo-local-dev-only-secret-do-not-use-in-prod";
  }
  return secret;
}
const JWT_EXPIRY_HOURS = Number(process.env.JWT_EXPIRY_HOURS || 24);

function b64urlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function b64urlDecode(input: string): string {
  const pad = "=".repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64").toString("utf8");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hashOtp(otp: string, salt: string): string {
  return sha256Hex(`${otp}||${salt}`);
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function generateSalt(): string {
  return crypto.randomBytes(16).toString("hex");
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
      mobile_hash: sha256Hex(payload.mobile),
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
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const claims = JSON.parse(b64urlDecode(body)) as JwtClaims;
    if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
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
    process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK !== "false"
  );
}

/** Public preview fallback controlled explicitly by NEXT_PUBLIC_USE_MOCK_FALLBACK. */
export function isMockFallbackAllowed(): boolean {
  return process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK !== "false";
}

/** Reject cross-site state-changing browser requests when Origin header is present. */
export function isSameOriginRequest(req: NextRequest): boolean {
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
    `SELECT s.id, u.account_status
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

  // Agency activity heartbeat (non-blocking best-effort, Blueprint §20.2)
  if (claims.role === "AGENCY_ADMIN") {
    pool
      .query(
        "UPDATE agency_profiles SET last_active_at = NOW(3) WHERE user_id = ?",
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

export function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null
  );
}
