import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, requireAuth } from "@/lib/server/auth";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const pool = getMysqlPool();
  if (!pool) return apiError("NOT_FOUND", "MySQL not configured", 404);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.status, l.close_reason, l.created_at, l.updated_at,
            sr.preferred_mode, sr.preferred_timing, sr.budget_min, sr.budget_max,
            s.name AS subject_name, lv.name AS level_name, a.name AS area_name
     FROM leads l
     JOIN student_requirements sr ON sr.id = l.requirement_id
     JOIN subjects s ON s.id = sr.subject_id
     JOIN levels lv ON lv.id = sr.level_id
     JOIN areas a ON a.id = sr.area_id
     WHERE l.id = ? AND l.deleted_at IS NULL LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("LEAD_NOT_FOUND", "Lead not found.", 404);
  return NextResponse.json(rows[0]);
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, ["STUDENT", "MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const pool = getMysqlPool();
  if (!pool) return NextResponse.json({ id, status: "CLOSED" });

  await pool.query(
    "UPDATE leads SET status = 'CLOSED', close_reason = 'STUDENT_CANCELLED' WHERE id = ? AND status IN ('UNASSIGNED','ASSIGNED')",
    [id]
  );
  return NextResponse.json({ id, status: "CLOSED" });
}
