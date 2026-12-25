import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN", "STAFF"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ queue: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT tp.id, u.full_name, u.account_status, tp.stream, tp.years_experience,
            tp.profile_completeness, c.name AS city_name, u.updated_at AS submitted_at
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     LEFT JOIN cities c ON c.id = tp.city_id
     WHERE u.account_status IN ('UNDER_REVIEW','PENDING') AND tp.deleted_at IS NULL
     ORDER BY u.updated_at ASC`
  );
  return NextResponse.json({ queue: rows });
}
