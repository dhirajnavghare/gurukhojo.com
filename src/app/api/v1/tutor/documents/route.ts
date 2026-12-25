import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
} from "@/lib/server/auth";
import { requireFeatureEnabled } from "@/lib/server/config-service";
import { buildPrivateDocKey, scanBufferWithClamAV } from "@/lib/server/integrations";
import { detectMagicBytes } from "@/lib/server/matching-utils";
import { savePrivateObject } from "@/lib/server/storage";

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

/**
 * POST /api/v1/tutor/documents
 * Supports real multipart/form-data uploads (magic-byte check, ClamAV buffer scan,
 * private disk storage outside public/ on Hostinger) and JSON metadata submissions.
 * ID documents without automated OCR masking enter MANUAL_REDACTION_REQUIRED (§8.2).
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const docBlock = await requireFeatureEnabled("tutor_document_verification");
  if (docBlock && !isDemoModeAllowed()) return docBlock;

  const contentType = req.headers.get("content-type") || "";
  let docType = "";
  let originalName = "";
  let mimeType: string | undefined;
  let fileSizeBytes: number | undefined;
  let fileBuffer: Buffer | null = null;

  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData().catch(() => null);
    if (!formData) return apiError("VALIDATION_ERROR", "Invalid multipart form data.", 400);
    docType = String(formData.get("doc_type") || "");
    if (!docType || !ALLOWED_DOC_TYPES.has(docType)) {
      return apiError("VALIDATION_ERROR", "Invalid doc_type.", 400);
    }
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return apiError("VALIDATION_ERROR", "file field is required in multipart upload.", 400);
    }
    originalName = file.name;
    fileSizeBytes = file.size;
    // Enforce size cap BEFORE buffering file bytes into memory (prevents OOM DoS on shared hosting).
    const preMaxBytes = ID_DOC_TYPES.has(docType) ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    if (fileSizeBytes <= 0 || fileSizeBytes > preMaxBytes) {
      return apiError(
        "VALIDATION_ERROR",
        `File size exceeds allowed limit (${preMaxBytes / (1024 * 1024)} MB).`,
        400
      );
    }
    fileBuffer = Buffer.from(await file.arrayBuffer());
    const detectedMime = detectMagicBytes(fileBuffer);
    if (!detectedMime) {
      return apiError(
        "VALIDATION_ERROR",
        "Unsupported or corrupted file header. Only valid JPEG, PNG, and PDF files are accepted.",
        400
      );
    }
    mimeType = detectedMime;
  } else {
    const body = (await req.json().catch(() => ({}))) as {
      doc_type?: string;
      original_name?: string;
      mime_type?: string;
      file_size_bytes?: number;
    };
    docType = body.doc_type || "";
    originalName = body.original_name || "";
    mimeType = body.mime_type;
    fileSizeBytes = body.file_size_bytes;
  }

  if (!docType || !ALLOWED_DOC_TYPES.has(docType)) {
    return apiError("VALIDATION_ERROR", "Invalid doc_type.", 400);
  }
  if (!originalName || typeof originalName !== "string") {
    return apiError("VALIDATION_ERROR", "original_name is required.", 400);
  }
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType)) {
    return apiError("VALIDATION_ERROR", "Only JPEG, PNG, and PDF files are allowed.", 400);
  }
  const maxBytes = ID_DOC_TYPES.has(docType) ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
  if (fileSizeBytes !== undefined && (fileSizeBytes <= 0 || fileSizeBytes > maxBytes)) {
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
      s3_key: buildPrivateDocKey("demo", originalName),
      status: ID_DOC_TYPES.has(docType) ? "MANUAL_REDACTION_REQUIRED" : "VIRUS_SCAN_OK",
    });
  }

  const [tp] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM tutor_profiles WHERE user_id = ? LIMIT 1",
    [auth.user.sub]
  );
  if (tp.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor profile not found.", 404);
  const tutorId = tp[0].id;

  const [[cnt]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM tutor_documents WHERE tutor_id = ?",
    [tutorId]
  );
  if (Number(cnt.cnt) >= 10) {
    return apiError("VALIDATION_ERROR", "Max 10 documents per tutor allowed (§2.4).", 422);
  }

  const scan = await scanBufferWithClamAV(fileBuffer ?? Buffer.from("staging-check"));
  if (!scan.clean) {
    return apiError("DOCUMENT_VIRUS_DETECTED", "Upload rejected by virus scan.", 422);
  }

  const docId = uuidv7();
  const s3Key = buildPrivateDocKey(tutorId, originalName);
  if (fileBuffer) {
    await savePrivateObject(s3Key, fileBuffer);
  }

  // Blueprint §8.2 OCR Failure Fallback: without an automated OCR masking daemon,
  // route ID documents safely into MANUAL_REDACTION_REQUIRED for staff review.
  const initialStatus = ID_DOC_TYPES.has(docType) ? "MANUAL_REDACTION_REQUIRED" : "VIRUS_SCAN_OK";

  await pool.query(
    `INSERT INTO tutor_documents
       (id, tutor_id, doc_type, s3_key, original_name, file_size_bytes, mime_type, virus_scan_ok, ocr_confidence, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    [docId, tutorId, docType, s3Key, originalName.slice(0, 255), fileSizeBytes ?? null, mimeType ?? null, 1, initialStatus]
  );
  return NextResponse.json({ document_id: docId, s3_key: s3Key, status: initialStatus, scan }, { status: 201 });
}
