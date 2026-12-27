import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isAgencyScopedStaff,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireStaffPermission,
  writeAuditLog,
} from "@/lib/server/auth";

import { redactAadhaarDigits } from "@/lib/server/integrations";

const VALID_STATUSES = new Set(["OPEN", "REVIEWED", "RESOLVED"]);

export async function GET(req: NextRequest) {
  const auth = await requireStaffPermission(req, "FEEDBACK_MGMT");
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ items: [] });
  }
  if (auth.user.role === "STAFF" && (await isAgencyScopedStaff(pool, auth.user.sub))) {
    return apiError("FORBIDDEN", "Platform feedback is restricted to platform administrators and platform staff.", 403);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, user_id, user_role, category, message, status, admin_reply, created_at, updated_at
     FROM feedback_items
     ORDER BY created_at DESC
     LIMIT 100`
  );
  return NextResponse.json({ items: rows });
}

export async function PATCH(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireStaffPermission(req, "FEEDBACK_MGMT");
  if ("error" in auth) return auth.error;
  const { id, status, admin_reply } = (await req.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    admin_reply?: string;
  };
  if (typeof id !== "string" || !id.trim() || !status || !VALID_STATUSES.has(status)) {
    return apiError("VALIDATION_ERROR", "Valid id and status (OPEN/REVIEWED/RESOLVED) required.", 400);
  }
  if (admin_reply !== undefined && (typeof admin_reply !== "string" || admin_reply.length > 1000)) {
    return apiError("VALIDATION_ERROR", "admin_reply must be a string up to 1000 characters.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: id || uuidv7(), status });
  }
  if (auth.user.role === "STAFF" && (await isAgencyScopedStaff(pool, auth.user.sub))) {
    return apiError("FORBIDDEN", "Platform feedback is restricted to platform administrators and platform staff.", 403);
  }
  const hasReply = admin_reply !== undefined;
  const cleanReply = hasReply ? redactAadhaarDigits(admin_reply.trim()) || null : null;
  const [upd] = hasReply
    ? await pool.query<ResultSetHeader>(
        "UPDATE feedback_items SET status = ?, admin_reply = ? WHERE id = ?",
        [status, cleanReply, id]
      )
    : await pool.query<ResultSetHeader>(
        "UPDATE feedback_items SET status = ? WHERE id = ?",
        [status, id]
      );
  if (upd.affectedRows === 0) {
    return apiError("NOT_FOUND", "Feedback item not found.", 404);
  }
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "FEEDBACK_UPDATED",
    entityType: "feedback_items",
    entityId: id,
    newValue: { status },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ id, status });
}
