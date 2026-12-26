import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, getAgencyScopeId, isDemoModeAllowed, requireStaffPermission } from "@/lib/server/auth";
import { buildCursorEnvelope, parsePagination } from "@/lib/server/pagination";

/** GET /api/v1/admin/tutors — Cursor-paginated tutor directory (§18.5.3). */
export async function GET(req: NextRequest) {
  const auth = await requireStaffPermission(req, "TUTOR_LEADS");
  if ("error" in auth) return auth.error;

  const { limit, cursor } = parsePagination(req.nextUrl.searchParams);
  const status = req.nextUrl.searchParams.get("account_status");
  const cityId = req.nextUrl.searchParams.get("city_id");

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ data: [], next_cursor: null, total_count: 0 });
  }

  const where = ["tp.deleted_at IS NULL", "u.deleted_at IS NULL"];
  const params: Array<string | number> = [];
  const countWhere = ["tp.deleted_at IS NULL", "u.deleted_at IS NULL"];
  const countParams: string[] = [];

  if (auth.user.role === "STAFF") {
    const agencyId = await getAgencyScopeId(pool, auth.user.sub);
    if (agencyId) {
      where.push("tp.agency_id = ?");
      params.push(agencyId);
      countWhere.push("tp.agency_id = ?");
      countParams.push(agencyId);
    }
  }
  const VALID_STATUSES = new Set(["PENDING", "UNDER_REVIEW", "WAITLIST", "ACTIVE", "REJECTED", "SUSPENDED", "DELETED"]);
  if (status) {
    if (!VALID_STATUSES.has(status)) {
      return apiError("VALIDATION_ERROR", "Invalid account_status filter.", 400);
    }
    where.push("u.account_status = ?");
    params.push(status);
    countWhere.push("u.account_status = ?");
    countParams.push(status);
  }
  if (cityId) {
    where.push("tp.city_id = ?");
    params.push(cityId);
    countWhere.push("tp.city_id = ?");
    countParams.push(cityId);
  }
  if (cursor) {
    where.push("tp.id < ?");
    params.push(cursor);
  }

  const [rows] = await pool.query<Array<RowDataPacket & { id: string }>>(
    `SELECT tp.id, u.id AS user_id, u.full_name, u.account_status, tp.is_verified,
            tp.availability_status, tp.is_inactive, tp.direct_access, tp.agency_id,
            tp.profile_completeness, tp.response_rate, tp.acceptance_rate,
            tp.consecutive_ignores, tp.response_penalty_active, tp.penalty_expires_at,
            c.name AS city_name, tp.created_at
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     LEFT JOIN cities c ON c.id = tp.city_id
     WHERE ${where.join(" AND ")}
     ORDER BY tp.id DESC
     LIMIT ?`,
    [...params, limit + 1]
  );

  const [[cnt]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id WHERE ${countWhere.join(" AND ")}`,
    countParams
  );
  return NextResponse.json(buildCursorEnvelope(rows, limit, Number(cnt?.cnt ?? 0)));
}
