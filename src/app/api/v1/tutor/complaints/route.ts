import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { notifyMainAdmins } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";

/**
 * GET /api/v1/tutor/complaints — Blueprint §5 Row 11:
 * Tutor views warnings and complaints filed against them (zero complainant PII).
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ complaints: [], warnings: [] });
  }

  const [tp] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM tutor_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [auth.user.sub]
  );
  if (tp.length === 0) return NextResponse.json({ complaints: [], warnings: [] });
  const tutorId = String(tp[0].id);

  const [complaints] = await pool.query<RowDataPacket[]>(
    `SELECT id, category, description, tutor_response, tutor_responded_at, status, created_at
     FROM complaints
     WHERE against_tutor_id = ? AND deleted_at IS NULL
     ORDER BY created_at DESC
     LIMIT 50`,
    [tutorId]
  );
  const [warnings] = await pool.query<RowDataPacket[]>(
    `SELECT id, note, created_at AS issued_at
     FROM tutor_warnings
     WHERE tutor_id = ?
     ORDER BY created_at DESC
     LIMIT 50`,
    [tutorId]
  );

  return NextResponse.json({ complaints, warnings });
}

/**
 * POST /api/v1/tutor/complaints — Tutor submits a response to a complaint against them.
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;

  const { complaint_id, response } = (await req.json().catch(() => ({}))) as {
    complaint_id?: string;
    response?: string;
  };
  const cleanComplaintId = typeof complaint_id === "string" ? complaint_id.trim() : "";
  const cleanResp = typeof response === "string" ? redactAadhaarDigits(response.trim()) : "";
  if (!cleanComplaintId || !cleanResp || cleanResp.length > 2000) {
    return apiError("VALIDATION_ERROR", "complaint_id and response (1-2000 chars) are required.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ complaint_id: cleanComplaintId, saved: true });
  }

  const [tp] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM tutor_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [auth.user.sub]
  );
  if (tp.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor profile not found.", 404);
  const tutorId = String(tp[0].id);

  const [upd] = await pool.query<ResultSetHeader>(
    `UPDATE complaints
     SET tutor_response = ?, tutor_responded_at = NOW(3)
     WHERE id = ? AND against_tutor_id = ? AND deleted_at IS NULL
       AND status IN ('OPEN','UNDER_REVIEW')`,
    [cleanResp, cleanComplaintId, tutorId]
  );
  if (upd.affectedRows === 0) {
    return apiError("NOT_FOUND", "Open complaint not found for this tutor.", 404);
  }

  await writeAuditLog({
    actorId: auth.user.sub,
    action: "TUTOR_COMPLAINT_RESPONSE",
    entityType: "complaints",
    entityId: cleanComplaintId,
    newValue: { response_length: cleanResp.length },
    ipAddress: getClientIp(req),
  });
  await notifyMainAdmins(
    pool,
    "Tutor Responded to Complaint",
    `Tutor ${tutorId} submitted a response on complaint ${cleanComplaintId}.`,
    { complaint_id: cleanComplaintId }
  );

  return NextResponse.json({ complaint_id: cleanComplaintId, saved: true });
}
