import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isSameOriginRequest, requireAuth } from "@/lib/server/auth";

const ALLOWED = new Set(["DEMO_SCHEDULED", "CONVERTED", "CLOSED"]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["TUTOR", "MAIN_ADMIN", "AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const { status, close_reason } = (await req.json().catch(() => ({}))) as {
    status?: string;
    close_reason?: string;
  };
  if (!status || !ALLOWED.has(status)) {
    return apiError("VALIDATION_ERROR", "Allowed status: DEMO_SCHEDULED, CONVERTED, CLOSED", 400);
  }
  const pool = getMysqlPool();
  if (!pool) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, tp.user_id AS tutor_user_id, ap.user_id AS agency_user_id
     FROM leads l
     LEFT JOIN tutor_profiles tp ON tp.id = l.accepted_by_tutor_id
     LEFT JOIN agency_profiles ap ON ap.id = l.assigned_to_agency_id
     WHERE l.id = ? AND l.deleted_at IS NULL LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("LEAD_NOT_FOUND", "Lead not found.", 404);

  const isAllowed =
    auth.user.role === "MAIN_ADMIN" ||
    (auth.user.role === "TUTOR" && rows[0].tutor_user_id === auth.user.sub) ||
    (auth.user.role === "AGENCY_ADMIN" && rows[0].agency_user_id === auth.user.sub);

  if (!isAllowed) {
    return apiError("FORBIDDEN", "You do not own this lead.", 403);
  }

  await pool.query(
    "UPDATE leads SET status = ?, close_reason = ? WHERE id = ?",
    [status, close_reason ?? null, id]
  );
  return NextResponse.json({ id, status });
}
