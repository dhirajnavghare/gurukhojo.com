import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, getClientIp, isSameOriginRequest, requireAuth, writeAuditLog } from "@/lib/server/auth";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const pool = getMysqlPool();
  if (!pool) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);

  // Enforce row-level ownership (prevents IDOR across students/tutors/agencies)
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.status, l.close_reason, l.created_at, l.updated_at,
            sr.user_id AS student_user_id,
            sr.preferred_mode, sr.preferred_timing, sr.budget_min, sr.budget_max,
            s.name AS subject_name, lv.name AS level_name, a.name AS area_name,
            tp.user_id AS tutor_user_id,
            ap.user_id AS agency_user_id
     FROM leads l
     JOIN student_requirements sr ON sr.id = l.requirement_id
     JOIN subjects s ON s.id = sr.subject_id
     JOIN levels lv ON lv.id = sr.level_id
     JOIN areas a ON a.id = sr.area_id
     LEFT JOIN tutor_profiles tp ON tp.id = l.accepted_by_tutor_id
     LEFT JOIN agency_profiles ap ON ap.id = l.assigned_to_agency_id
     WHERE l.id = ? AND l.deleted_at IS NULL LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("LEAD_NOT_FOUND", "Lead not found.", 404);

  const row = rows[0];
  const isOwner =
    auth.user.role === "MAIN_ADMIN" ||
    row.student_user_id === auth.user.sub ||
    row.tutor_user_id === auth.user.sub ||
    row.agency_user_id === auth.user.sub;

  if (!isOwner) {
    return apiError("FORBIDDEN", "You do not have access to this lead.", 403);
  }

  return NextResponse.json({
    id: row.id,
    status: row.status,
    close_reason: row.close_reason,
    created_at: row.created_at,
    updated_at: row.updated_at,
    preferred_mode: row.preferred_mode,
    preferred_timing: row.preferred_timing,
    budget_min: row.budget_min,
    budget_max: row.budget_max,
    subject_name: row.subject_name,
    level_name: row.level_name,
    area_name: row.area_name,
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["STUDENT", "MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const pool = getMysqlPool();
  if (!pool) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.status, sr.user_id AS student_user_id
     FROM leads l
     JOIN student_requirements sr ON sr.id = l.requirement_id
     WHERE l.id = ? AND l.deleted_at IS NULL LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("LEAD_NOT_FOUND", "Lead not found.", 404);
  if (auth.user.role !== "MAIN_ADMIN" && rows[0].student_user_id !== auth.user.sub) {
    return apiError("FORBIDDEN", "You can only cancel your own lead.", 403);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query<ResultSetHeader>(
      "UPDATE leads SET status = 'CLOSED', close_reason = 'STUDENT_CANCELLED', closed_at = NOW(3) WHERE id = ? AND status IN ('UNASSIGNED','ASSIGNED')",
      [id]
    );
    if (result.affectedRows === 0) {
      await conn.rollback();
      return apiError(
        "CONFLICT",
        "Only UNASSIGNED or ASSIGNED leads can be cancelled.",
        409
      );
    }
    await conn.query(
      "UPDATE lead_assignments SET status = 'TIMEOUT' WHERE lead_id = ? AND status = 'ASSIGNED'",
      [id]
    );
    await conn.query(
      "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'CLOSED', ?, ?)",
      [uuidv7(), id, auth.user.sub, JSON.stringify({ close_reason: "STUDENT_CANCELLED" })]
    );
    await conn.commit();
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "LEAD_CANCELLED",
      entityType: "leads",
      entityId: id,
      newValue: { close_reason: "STUDENT_CANCELLED" },
      ipAddress: getClientIp(req),
    });
  } catch (err) {
    await conn.rollback();
    console.error("[LEAD:CANCEL_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to cancel lead.", 500);
  } finally {
    conn.release();
  }
  return NextResponse.json({ id, status: "CLOSED" });
}
