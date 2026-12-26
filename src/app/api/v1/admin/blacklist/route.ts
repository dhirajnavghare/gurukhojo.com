import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { redactAadhaarDigits } from "@/lib/server/integrations";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ blacklist: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT id, mobile, reason, created_at FROM student_blacklist ORDER BY created_at DESC LIMIT 200"
  );
  return NextResponse.json({ blacklist: rows });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { mobile, reason } = (await req.json().catch(() => ({}))) as {
    mobile?: unknown;
    reason?: unknown;
  };
  const clean = typeof mobile === "string" ? mobile.replace(/\D/g, "") : "";
  const cleanReason =
    typeof reason === "string" ? redactAadhaarDigits(reason.trim()).slice(0, 500) : "";
  if (!/^[6-9]\d{9}$/.test(clean) || !cleanReason) {
    return apiError("VALIDATION_ERROR", "Valid 10-digit mobile and reason (max 500 chars) required.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), mobile: clean });
  }

  const newId = uuidv7();
  await pool.query(
    `INSERT INTO student_blacklist (id, mobile, reason, created_by)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE reason = VALUES(reason), is_permanent = 1, expires_at = NULL`,
    [newId, clean, cleanReason, auth.user.sub]
  );
  const [savedRows] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM student_blacklist WHERE mobile = ? LIMIT 1",
    [clean]
  );
  const savedId = savedRows[0]?.id ? String(savedRows[0].id) : newId;
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "STUDENT_BLACKLISTED",
    entityType: "student_blacklist",
    entityId: savedId,
    newValue: { mobile_last4: clean.slice(-4), reason: cleanReason },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ id: savedId, mobile: clean }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const mobile = (req.nextUrl.searchParams.get("mobile") || "").replace(/\D/g, "");
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return apiError("VALIDATION_ERROR", "Valid 10-digit mobile query parameter is required.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ removed: mobile });
  }
  await pool.query("DELETE FROM student_blacklist WHERE mobile = ?", [mobile]);
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "STUDENT_UNBLACKLISTED",
    entityType: "student_blacklist",
    newValue: { mobile_last4: mobile.slice(-4) },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ removed: mobile });
}
