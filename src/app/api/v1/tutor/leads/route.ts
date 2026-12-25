import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ assignments: [] });
  }

  // Student contact revealed ONLY when assignment status = 'ACCEPTED' (Invariant #10)
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT la.id AS assignment_id, la.lead_id, la.status, l.status AS lead_status,
            s.name AS subject_name, lv.name AS level_name, a.name AS area_name,
            sr.preferred_timing, sr.budget_min, sr.budget_max, la.assigned_at,
            IF(la.status = 'ACCEPTED', sr.contact_name, NULL) AS contact_name,
            IF(la.status = 'ACCEPTED', sr.contact_mobile, NULL) AS contact_mobile,
            IF(la.status = 'ACCEPTED', sr.contact_email, NULL) AS contact_email
     FROM lead_assignments la
     JOIN leads l ON l.id = la.lead_id
     JOIN student_requirements sr ON sr.id = l.requirement_id
     JOIN subjects s ON s.id = sr.subject_id
     JOIN levels lv ON lv.id = sr.level_id
     JOIN areas a ON a.id = sr.area_id
     JOIN tutor_profiles tp ON tp.id = la.tutor_id
     WHERE tp.user_id = ?
     ORDER BY la.assigned_at DESC`,
    [auth.user.sub]
  );
  return NextResponse.json({ assignments: rows });
}
