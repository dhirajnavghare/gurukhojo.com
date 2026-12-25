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

  if (rows.length === 0) {
    return NextResponse.json({ queue: [] });
  }

  const tutorIds = rows.map((r) => String(r.id));
  const [subjRows] = await pool.query<RowDataPacket[]>(
    `SELECT ts.tutor_id, CONCAT(s.name, ' (', l.name, ')') AS label
     FROM tutor_subjects ts
     JOIN subjects s ON s.id = ts.subject_id
     JOIN levels l ON l.id = ts.level_id
     WHERE ts.tutor_id IN (?)`,
    [tutorIds]
  );
  const [areaRows] = await pool.query<RowDataPacket[]>(
    `SELECT tsa.tutor_id, a.name
     FROM tutor_service_areas tsa
     JOIN areas a ON a.id = tsa.area_id
     WHERE tsa.tutor_id IN (?)`,
    [tutorIds]
  );
  const [docRows] = await pool.query<RowDataPacket[]>(
    `SELECT tutor_id,
            COUNT(*) AS documents_count,
            SUM(CASE WHEN status = 'MANUAL_REDACTION_REQUIRED' THEN 1 ELSE 0 END) AS pending_redaction
     FROM tutor_documents
     WHERE tutor_id IN (?)
     GROUP BY tutor_id`,
    [tutorIds]
  );

  const subjMap = new Map<string, string[]>();
  for (const s of subjRows) {
    const k = String(s.tutor_id);
    const list = subjMap.get(k) ?? [];
    list.push(String(s.label));
    subjMap.set(k, list);
  }
  const areaMap = new Map<string, string[]>();
  for (const a of areaRows) {
    const k = String(a.tutor_id);
    const list = areaMap.get(k) ?? [];
    list.push(String(a.name));
    areaMap.set(k, list);
  }
  const docMap = new Map<string, { count: number; pendingRedaction: number }>();
  for (const d of docRows) {
    docMap.set(String(d.tutor_id), {
      count: Number(d.documents_count ?? 0),
      pendingRedaction: Number(d.pending_redaction ?? 0),
    });
  }

  const queue = rows.map((r) => {
    const tid = String(r.id);
    const docs = docMap.get(tid) ?? { count: 0, pendingRedaction: 0 };
    return {
      ...r,
      documents_count: docs.count,
      ocr_status: docs.pendingRedaction > 0 ? "MANUAL_REDACTION_REQUIRED" : "VIRUS_SCAN_OK",
      subjects: subjMap.get(tid) ?? [],
      service_areas: areaMap.get(tid) ?? [],
    };
  });
  return NextResponse.json({ queue });
}
