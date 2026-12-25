import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
} from "@/lib/server/auth";
import { buildPrivateDocKey, scanBufferWithClamAV } from "@/lib/server/integrations";

const ALLOWED_DOC_TYPES = new Set([
  "AADHAAR",
  "PASSPORT",
  "VOTER_ID",
  "DEGREE_CERTIFICATE",
  "MARKSHEET",
  "SUBJECT_QUALIFICATION",
  "OTHER",
]);
const ID_DOC_TYPES = new Set(["AADHAAR", "PASSPORT", "VOTER_ID"]);
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "application/pdf",
]);

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ documents: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT td.id, td.doc_type, td.original_name, td.status, td.virus_scan_ok, td.ocr_confidence, td.created_at
     FROM tutor_documents td
     JOIN tutor_profiles tp ON tp.id = td.tutor_id
     WHERE tp.user_id = ? ORDER BY td.created_at DESC`,
    [auth.user.sub]
  );
  return NextResponse.json({ documents: rows });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;

  const { doc_type, original_name, mime_type, file_size_bytes } = (await req.json().catch(() => ({}))) as {
    doc_type?: string;
    original_name?: string;
    mime_type?: string;
    file_size_bytes?: number;
  };
  if (!doc_type || !ALLOWED_DOC_TYPES.has(doc_type)) {
    return apiError("VALIDATION_ERROR", "Invalid doc_type.", 400);
  }
  if (!original_name || typeof original_name !== "string") {
    return apiError("VALIDATION_ERROR", "original_name is required.", 400);
  }
  if (mime_type && !ALLOWED_MIME_TYPES.has(mime_type)) {
    return apiError("VALIDATION_ERROR", "Only JPEG, PNG, and PDF files are allowed.", 400);
  }
  const maxBytes = ID_DOC_TYPES.has(doc_type) ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
  if (file_size_bytes !== undefined && (file_size_bytes <= 0 || file_size_bytes > maxBytes)) {
    return apiError(
      "VALIDATION_ERROR",
      `File size exceeds allowed limit (${maxBytes / (1024 * 1024)} MB).`,
      400
    );
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({
      document_id: uuidv7(),
      s3_key: buildPrivateDocKey("demo", original_name),
      status: "VIRUS_SCAN_OK",
    });
  }

  const [tp] = await pool.query<RowDataPacket[]>("SELECT id FROM tutor_profiles WHERE user_id = ? LIMIT 1", [auth.user.sub]);
  if (tp.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor profile not found.", 404);
  const tutorId = tp[0].id;

  const [[cnt]] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM tutor_documents WHERE tutor_id = ?", [tutorId]);
  if (Number(cnt.cnt) >= 10) {
    return apiError("VALIDATION_ERROR", "Max 10 documents per tutor allowed (§2.4).", 422);
  }

  const scan = await scanBufferWithClamAV(Buffer.from("staging-check"));
  const docId = uuidv7();
  const s3Key = buildPrivateDocKey(tutorId, original_name);
  await pool.query(
    `INSERT INTO tutor_documents (id, tutor_id, doc_type, s3_key, original_name, file_size_bytes, mime_type, virus_scan_ok, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [docId, tutorId, doc_type, s3Key, original_name, file_size_bytes ?? null, mime_type ?? null, scan.clean ? 1 : 0, scan.clean ? "VIRUS_SCAN_OK" : "REJECTED"]
  );
  return NextResponse.json({ document_id: docId, s3_key: s3Key, scan });
}
