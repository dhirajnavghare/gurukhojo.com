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

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const { field_name, new_value, reason } = (await req.json().catch(() => ({}))) as {
    field_name?: string;
    new_value?: unknown;
    reason?: string;
  };
  if (!field_name || new_value === undefined || !reason) {
    return apiError("VALIDATION_ERROR", "field_name, new_value, and reason are required.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), status: "PENDING" });
  }

  const [tp] = await pool.query<RowDataPacket[]>("SELECT id FROM tutor_profiles WHERE user_id = ? LIMIT 1", [auth.user.sub]);
  if (tp.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor not found.", 404);

  const id = uuidv7();
  await pool.query(
    `INSERT INTO profile_change_requests (id, tutor_id, field_name, new_value, reason, status)
     VALUES (?, ?, ?, ?, ?, 'PENDING')`,
    [id, tp[0].id, field_name, JSON.stringify(new_value), reason]
  );
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "UPDATE_REQUEST_SUBMITTED",
    entityType: "profile_change_requests",
    entityId: id,
    newValue: { field_name, reason },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ id, status: "PENDING" }, { status: 201 });
}
