import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireStaffPermission } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireStaffPermission(req, "DOC_VERIFICATION");
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ documents: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT td.id, td.tutor_id, u.full_name AS tutor_name, td.doc_type, td.original_name,
            td.ocr_confidence, td.redaction_locked_by, td.status, td.created_at
     FROM tutor_documents td
     JOIN tutor_profiles tp ON tp.id = td.tutor_id
     JOIN users u ON u.id = tp.user_id
     WHERE td.status = 'MANUAL_REDACTION_REQUIRED'
     ORDER BY td.created_at ASC`
  );
  return NextResponse.json({ documents: rows });
}
