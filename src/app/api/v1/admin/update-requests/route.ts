import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";

/** GET /api/v1/admin/update-requests — List locked-field & subject-addition requests. */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const rawStatus = (req.nextUrl.searchParams.get("status") || "PENDING").toUpperCase();
  if (rawStatus !== "PENDING" && rawStatus !== "APPROVED" && rawStatus !== "REJECTED") {
    return apiError("VALIDATION_ERROR", "status must be PENDING, APPROVED, or REJECTED.", 400);
  }
  const status = rawStatus;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ profile_change_requests: [], subject_addition_requests: [] });
  }

  const [profileRequests] = await pool.query<RowDataPacket[]>(
    `SELECT pcr.id, pcr.tutor_id, u.full_name AS tutor_name, pcr.field_name,
            pcr.old_value, pcr.new_value, pcr.reason, pcr.status, pcr.review_note, pcr.created_at
     FROM profile_change_requests pcr
     JOIN tutor_profiles tp ON tp.id = pcr.tutor_id
     JOIN users u ON u.id = tp.user_id
     WHERE pcr.status = ? AND tp.deleted_at IS NULL AND u.deleted_at IS NULL
     ORDER BY pcr.created_at ASC LIMIT 100`,
    [status]
  );

  const [subjectRequests] = await pool.query<RowDataPacket[]>(
    `SELECT sar.id, sar.tutor_id, u.full_name AS tutor_name, sar.requested_name,
            sar.level_id, l.name AS level_name, sar.reason, sar.status, sar.created_at
     FROM subject_addition_requests sar
     JOIN tutor_profiles tp ON tp.id = sar.tutor_id
     JOIN users u ON u.id = tp.user_id
     LEFT JOIN levels l ON l.id = sar.level_id
     WHERE sar.status = ? AND tp.deleted_at IS NULL AND u.deleted_at IS NULL
     ORDER BY sar.created_at ASC LIMIT 100`,
    [status]
  );

  return NextResponse.json({
    profile_change_requests: profileRequests,
    subject_addition_requests: subjectRequests,
  });
}
