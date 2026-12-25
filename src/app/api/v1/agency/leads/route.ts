import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ leads: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.status, l.agency_routed_at, s.name AS subject_name, lv.name AS level_name, a.name AS area_name,
            tu.full_name AS assigned_tutor_name
     FROM leads l
     JOIN agency_profiles ap ON ap.id = l.assigned_to_agency_id
     JOIN student_requirements sr ON sr.id = l.requirement_id
     JOIN subjects s ON s.id = sr.subject_id
     JOIN levels lv ON lv.id = sr.level_id
     JOIN areas a ON a.id = sr.area_id
     LEFT JOIN tutor_profiles tp ON tp.id = l.accepted_by_tutor_id
     LEFT JOIN users tu ON tu.id = tp.user_id
     WHERE ap.user_id = ? ORDER BY l.created_at DESC`,
    [auth.user.sub]
  );
  return NextResponse.json({ leads: rows });
}
