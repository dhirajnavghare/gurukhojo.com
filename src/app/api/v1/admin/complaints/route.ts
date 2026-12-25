import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireStaffPermission } from "@/lib/server/auth";
import { buildCursorEnvelope, parsePagination } from "@/lib/server/pagination";

/** GET /api/v1/admin/complaints — Cursor-paginated complaint queue (§14, §18.5.3). */
export async function GET(req: NextRequest) {
  const auth = await requireStaffPermission(req, "COMPLAINT_MGMT");
  if ("error" in auth) return auth.error;

  const { limit, cursor } = parsePagination(req.nextUrl.searchParams);
  const status = req.nextUrl.searchParams.get("status");
  const tutorId = req.nextUrl.searchParams.get("tutor_id");

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ data: [], next_cursor: null, total_count: 0 });
  }

  const where = ["c.deleted_at IS NULL"];
  const params: Array<string | number> = [];
  if (status) {
    where.push("c.status = ?");
    params.push(status);
  }
  if (tutorId) {
    where.push("c.against_tutor_id = ?");
    params.push(tutorId);
  }
  if (cursor) {
    where.push("c.id < ?");
    params.push(cursor);
  }

  const [rows] = await pool.query<Array<RowDataPacket & { id: string }>>(
    `SELECT c.id, c.against_tutor_id, tu.full_name AS tutor_name,
            c.filed_by, fu.full_name AS filed_by_name, c.lead_id,
            c.category, c.description, c.status, c.is_verified,
            c.resolution_note, c.created_at
     FROM complaints c
     JOIN tutor_profiles tp ON tp.id = c.against_tutor_id
     JOIN users tu ON tu.id = tp.user_id
     JOIN users fu ON fu.id = c.filed_by
     WHERE ${where.join(" AND ")}
     ORDER BY c.id DESC
     LIMIT ?`,
    [...params, limit + 1]
  );

  const countWhere = ["deleted_at IS NULL"];
  const countParams: string[] = [];
  if (status) {
    countWhere.push("status = ?");
    countParams.push(status);
  }
  if (tutorId) {
    countWhere.push("against_tutor_id = ?");
    countParams.push(tutorId);
  }
  const [[cnt]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM complaints WHERE ${countWhere.join(" AND ")}`,
    countParams
  );
  return NextResponse.json(buildCursorEnvelope(rows, limit, Number(cnt?.cnt ?? 0)));
}
