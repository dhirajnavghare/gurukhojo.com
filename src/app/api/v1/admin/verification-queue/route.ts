import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  isAgencyScopedStaff,
  isDemoModeAllowed,
  requireStaffPermission,
} from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireStaffPermission(req, "DOC_VERIFICATION");
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ queue: [] });
  }
  if (auth.user.role === "STAFF" && (await isAgencyScopedStaff(pool, auth.user.sub))) {
    return apiError(
      "FORBIDDEN",
      "Tutor verification queue and documents are restricted to platform administrators and platform staff.",
      403
    );
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT tp.id, u.full_name, u.account_status, tp.stream, tp.years_experience,
            tp.profile_completeness, c.name AS city_name, u.updated_at AS submitted_at
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     LEFT JOIN cities c ON c.id = tp.city_id
     WHERE u.account_status IN ('UNDER_REVIEW','PENDING') AND tp.deleted_at IS NULL AND u.deleted_at IS NULL
     ORDER BY u.updated_at ASC
     LIMIT 100`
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
    `SELECT id, tutor_id, doc_type, original_name, status, subject_id
     FROM tutor_documents
     WHERE tutor_id IN (?) AND status <> 'REJECTED'
     ORDER BY created_at ASC`,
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
  const docListMap = new Map<
    string,
    Array<{ id: string; doc_type: string; original_name: string; status: string; subject_id: string | null }>
  >();
  for (const d of docRows) {
    const k = String(d.tutor_id);
    const list = docListMap.get(k) ?? [];
    list.push({
      id: String(d.id),
      doc_type: String(d.doc_type),
      original_name: String(d.original_name || d.doc_type),
      status: String(d.status),
      subject_id: d.subject_id ? String(d.subject_id) : null,
    });
    docListMap.set(k, list);
  }

  const queue = rows.map((r) => {
    const tid = String(r.id);
    const docs = docListMap.get(tid) ?? [];
    const pendingRedaction = docs.filter((d) => d.status === "MANUAL_REDACTION_REQUIRED").length;
    const pendingUnscanned = docs.filter((d) => d.status === "PENDING").length;
    const ocrStatus =
      docs.length === 0
        ? "NO_DOCS"
        : pendingRedaction > 0
        ? "MANUAL_REDACTION_REQUIRED"
        : pendingUnscanned > 0
        ? "PENDING"
        : docs.every((d) => d.status === "APPROVED")
        ? "APPROVED"
        : "VIRUS_SCAN_OK";
    return {
      ...r,
      documents_count: docs.length,
      documents: docs,
      ocr_status: ocrStatus,
      subjects: subjMap.get(tid) ?? [],
      service_areas: areaMap.get(tid) ?? [],
    };
  });
  return NextResponse.json({ queue });
}
