import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, hasStaffModulePermission, isDemoModeAllowed, resolveAgencyScope } from "@/lib/server/auth";

/**
 * GET /api/v1/agency/complaints — Blueprint §5 Row 11:
 * Agency Admin (and AGENCY:<id> scoped Staff with COMPLAINT_MGMT) view complaints about affiliated tutors only.
 * Never returns complainant PII.
 */
export async function GET(req: NextRequest) {
  const scope = await resolveAgencyScope(req);
  if ("error" in scope) return scope.error;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ complaints: [] });
  }
  if (!scope.isAgencyAdmin && !(await hasStaffModulePermission(pool, scope.user.sub, "COMPLAINT_MGMT"))) {
    return apiError("FORBIDDEN", "Missing required module permission: COMPLAINT_MGMT.", 403);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT c.id, c.category, c.description, c.tutor_response, c.tutor_responded_at,
            c.status, c.created_at, u.full_name AS tutor_name
     FROM complaints c
     JOIN tutor_profiles tp ON tp.id = c.against_tutor_id
     JOIN users u ON u.id = tp.user_id
     WHERE tp.agency_id = ? AND c.deleted_at IS NULL
     ORDER BY c.created_at DESC
     LIMIT 100`,
    [scope.agencyId]
  );

  return NextResponse.json({ complaints: rows });
}
