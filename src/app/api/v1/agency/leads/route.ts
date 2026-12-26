import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, hasStaffModulePermission, isDemoModeAllowed, resolveAgencyScope } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const scope = await resolveAgencyScope(req);
  if ("error" in scope) return scope.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ leads: [] });
  }
  if (!scope.isAgencyAdmin && !(await hasStaffModulePermission(pool, scope.user.sub, "TUTOR_LEADS"))) {
    return apiError("FORBIDDEN", "Missing required module permission: TUTOR_LEADS.", 403);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.status, l.agency_routed_at, s.name AS subject_name, lv.name AS level_name, a.name AS area_name,
            tu.full_name AS assigned_tutor_name
     FROM leads l
     JOIN student_requirements sr ON sr.id = l.requirement_id
     JOIN subjects s ON s.id = sr.subject_id
     JOIN levels lv ON lv.id = sr.level_id
     JOIN areas a ON a.id = sr.area_id
     LEFT JOIN tutor_profiles tp ON tp.id = l.accepted_by_tutor_id
     LEFT JOIN users tu ON tu.id = tp.user_id
     WHERE l.assigned_to_agency_id = ? AND l.deleted_at IS NULL
     ORDER BY l.created_at DESC
     LIMIT 100`,
    [scope.agencyId]
  );

  // Attach affiliated tutors' accept/reject/timeout history per agency-routed lead
  const leadIds = rows.map((r) => String(r.id));
  const historyMap = new Map<string, Array<{ tutor_name: string; status: string; assigned_at: unknown; responded_at: unknown }>>();
  if (leadIds.length > 0) {
    const placeholders = leadIds.map(() => "?").join(",");
    const [asgnRows] = await pool.query<RowDataPacket[]>(
      `SELECT la.lead_id, la.status, la.assigned_at, la.responded_at, u.full_name AS tutor_name
       FROM lead_assignments la
       JOIN tutor_profiles tp ON tp.id = la.tutor_id
       JOIN users u ON u.id = tp.user_id
       WHERE la.lead_id IN (${placeholders}) AND tp.agency_id = ?
       ORDER BY la.assigned_at DESC`,
      [...leadIds, scope.agencyId]
    );
    for (const a of asgnRows) {
      const lid = String(a.lead_id);
      const list = historyMap.get(lid) ?? [];
      list.push({
        tutor_name: String(a.tutor_name || "Tutor"),
        status: String(a.status),
        assigned_at: a.assigned_at,
        responded_at: a.responded_at,
      });
      historyMap.set(lid, list);
    }
  }

  return NextResponse.json({
    leads: rows.map((r) => ({
      ...r,
      assignment_history: historyMap.get(String(r.id)) ?? [],
    })),
  });
}
