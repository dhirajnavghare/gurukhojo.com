import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, getAgencyScopeId, isDemoModeAllowed, requireStaffPermission } from "@/lib/server/auth";
import { buildCursorEnvelope, parsePagination } from "@/lib/server/pagination";

const VALID_COMPLAINT_STATUSES = new Set([
  "OPEN",
  "UNDER_REVIEW",
  "RESOLVED_NO_ACTION",
  "WARNING_ISSUED",
  "SUSPENDED",
  "CLOSED",
]);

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
  const countWhere = ["c.deleted_at IS NULL"];
  const countParams: string[] = [];

  // Enforce AGENCY:<id> tenant scoping so agency staff cannot view platform-wide complaints or complainant PII (§13.7)
  let hideComplainantPii = false;
  if (auth.user.role === "STAFF") {
    const agencyId = await getAgencyScopeId(pool, auth.user.sub);
    if (agencyId) {
      hideComplainantPii = true;
      where.push("tp.agency_id = ?");
      params.push(agencyId);
      countWhere.push("tp.agency_id = ?");
      countParams.push(agencyId);
    }
  }
  if (status) {
    if (!VALID_COMPLAINT_STATUSES.has(status)) {
      return apiError("VALIDATION_ERROR", "Invalid complaint status filter.", 400);
    }
    where.push("c.status = ?");
    params.push(status);
    countWhere.push("c.status = ?");
    countParams.push(status);
  }
  if (tutorId) {
    where.push("c.against_tutor_id = ?");
    params.push(tutorId);
    countWhere.push("c.against_tutor_id = ?");
    countParams.push(tutorId);
  }
  if (cursor) {
    where.push("c.id < ?");
    params.push(cursor);
  }

  const [rows] = await pool.query<Array<RowDataPacket & { id: string }>>(
    `SELECT c.id, c.against_tutor_id, tu.full_name AS tutor_name,
            c.filed_by, fu.full_name AS filed_by_name, c.lead_id,
            c.category, c.description, c.tutor_response, c.tutor_responded_at,
            c.status, c.is_verified, c.resolution_note, c.created_at
     FROM complaints c
     JOIN tutor_profiles tp ON tp.id = c.against_tutor_id
     JOIN users tu ON tu.id = tp.user_id
     JOIN users fu ON fu.id = c.filed_by
     WHERE ${where.join(" AND ")}
     ORDER BY c.id DESC
     LIMIT ?`,
    [...params, limit + 1]
  );

  const sanitized = hideComplainantPii
    ? rows.map((r) => ({ ...r, filed_by: null, filed_by_name: null }))
    : rows;

  const [[cnt]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM complaints c JOIN tutor_profiles tp ON tp.id = c.against_tutor_id WHERE ${countWhere.join(" AND ")}`,
    countParams
  );
  return NextResponse.json(buildCursorEnvelope(sanitized, limit, Number(cnt?.cnt ?? 0)));
}
