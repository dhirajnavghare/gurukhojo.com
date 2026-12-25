import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, isSameOriginRequest, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ tutors: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT tp.id, u.full_name, u.account_status, tp.stream, tp.teaching_mode,
            tp.availability_status, tp.direct_access, tp.is_verified, tp.response_rate, tp.acceptance_rate
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     JOIN agency_profiles ap ON ap.id = tp.agency_id
     WHERE ap.user_id = ? AND tp.deleted_at IS NULL`,
    [auth.user.sub]
  );
  return NextResponse.json({ tutors: rows });
}

export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { tutor_id, availability_status, direct_access } = (await req.json().catch(() => ({}))) as {
    tutor_id?: string;
    availability_status?: "AVAILABLE" | "BUSY";
    direct_access?: boolean;
  };
  if (!tutor_id) return apiError("VALIDATION_ERROR", "tutor_id required.", 400);
  if (
    availability_status !== undefined &&
    availability_status !== "AVAILABLE" &&
    availability_status !== "BUSY"
  ) {
    return apiError("VALIDATION_ERROR", "availability_status must be AVAILABLE or BUSY.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Updated (demo)" });
  }

  const [upd] = await pool.query<ResultSetHeader>(
    `UPDATE tutor_profiles tp
     JOIN agency_profiles ap ON ap.id = tp.agency_id
     SET tp.availability_status = COALESCE(?, tp.availability_status),
         tp.direct_access = COALESCE(?, tp.direct_access),
         tp.busy_since = IF(? = 'BUSY', NOW(3), tp.busy_since)
     WHERE tp.id = ? AND ap.user_id = ? AND tp.deleted_at IS NULL`,
    [availability_status ?? null, direct_access === undefined ? null : direct_access ? 1 : 0, availability_status ?? null, tutor_id, auth.user.sub]
  );
  if (upd.affectedRows === 0) {
    return apiError("NOT_FOUND", "Tutor not found in your agency.", 404);
  }
  return NextResponse.json({ message: "Agency tutor updated." });
}
