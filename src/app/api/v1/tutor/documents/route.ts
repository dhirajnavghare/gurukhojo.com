import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { requireFeatureEnabled } from "@/lib/server/config-service";
import { notifyUserWithRetry, recomputeTutorCompleteness } from "@/lib/server/governance";
import { buildPrivateDocKey, scanBufferWithClamAV } from "@/lib/server/integrations";
import { detectMagicBytes } from "@/lib/server/matching-utils";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { checkUploadContentLength } from "@/lib/server/request-guards";
import { savePrivateObject, deletePrivateObject } from "@/lib/server/storage";

const EDU_DOC_TYPES = new Set([
  "DEGREE_CERTIFICATE",
  "MARKSHEET",
  "SUBJECT_QUALIFICATION",
]);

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
    `SELECT td.id, td.doc_type, td.subject_id, td.original_name, td.status, td.virus_scan_ok, td.ocr_confidence, td.created_at
     FROM tutor_documents td
     JOIN tutor_profiles tp ON tp.id = td.tutor_id
     WHERE tp.user_id = ? AND tp.deleted_at IS NULL
     ORDER BY td.created_at DESC
     LIMIT 50`,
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
  const rl = checkRateLimit(`doc_upload:${auth.user.sub}`, 20, 60 * 60 * 1000);
  if (!rl.allowed) {
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      `Too many document uploads. Retry in ${rl.retryAfterSecs}s.`,
      429
    );
  }
  const docBlock = await requireFeatureEnabled("tutor_document_verification");
  if (docBlock && !isDemoModeAllowed()) return docBlock;

  const contentType = req.headers.get("content-type") || "";
  let docType = "";
  let subjectId: string | null = null;
  let originalName = "";
  let mimeType: string | undefined;
  let fileSizeBytes: number | undefined;
  let fileBuffer: Buffer | null = null;

  if (contentType.includes("multipart/form-data")) {
    const oversized = checkUploadContentLength(req);
    if (oversized) return oversized;
    const formData = await req.formData().catch(() => null);
    if (!formData) return apiError("VALIDATION_ERROR", "Invalid multipart form data.", 400);
    docType = String(formData.get("doc_type") || "");
    const rawSubj = formData.get("subject_id");
    subjectId = typeof rawSubj === "string" && rawSubj.trim() ? rawSubj.trim() : null;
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
    if (docType === "OTHER" && detectedMime === "application/pdf") {
      return apiError(
        "VALIDATION_ERROR",
        "Profile photos must be JPEG or PNG images (PDF is not allowed).",
        400
      );
    }
    mimeType = detectedMime;
  } else {
    if (getMysqlPool() || !isDemoModeAllowed()) {
      return apiError(
        "VALIDATION_ERROR",
        "Document uploads must use multipart/form-data with a real file.",
        400
      );
    }
    const body = (await req.json().catch(() => ({}))) as {
      doc_type?: string;
      subject_id?: string | null;
      original_name?: string;
      mime_type?: string;
      file_size_bytes?: number;
    };
    docType = body.doc_type || "";
    subjectId = typeof body.subject_id === "string" && body.subject_id.trim() ? body.subject_id.trim() : null;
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
    "SELECT id, is_verified FROM tutor_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [auth.user.sub]
  );
  if (tp.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor profile not found.", 404);
  const tutorId = String(tp[0].id);
  // Lock verification documents (edu, subject qualifications, gov IDs) post-approval.
  // An approved 'educational_documents' Update Request unlocks ONLY education/subject docs, never gov IDs.
  if (Boolean(tp[0].is_verified) && docType !== "OTHER") {
    if (!EDU_DOC_TYPES.has(docType)) {
      return apiError(
        "LOCKED_FIELD_CHANGE_REQUIRES_REQUEST",
        "Government ID documents cannot be replaced via an educational_documents update request.",
        403
      );
    }
    const [unlockRows] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM profile_change_requests
       WHERE tutor_id = ? AND field_name = 'educational_documents'
         AND status = 'APPROVED' AND reviewed_at >= DATE_SUB(NOW(3), INTERVAL 7 DAY)
       LIMIT 1`,
      [tutorId]
    );
    if (unlockRows.length === 0) {
      return apiError(
        "LOCKED_FIELD_CHANGE_REQUIRES_REQUEST",
        "Verification documents are locked after approval. Submit an Update Request to modify them.",
        403
      );
    }
  }
  if (subjectId) {
    const [subjRows] = await pool.query<RowDataPacket[]>(
      "SELECT subject_id FROM tutor_subjects WHERE tutor_id = ? AND subject_id = ? LIMIT 1",
      [tutorId, subjectId]
    );
    if (subjRows.length === 0) {
      return apiError("VALIDATION_ERROR", "Selected subject_id is not listed under your taught subjects.", 400);
    }
  }

  const scan = await scanBufferWithClamAV(fileBuffer ?? Buffer.from("staging-check"));
  if (!scan.clean) {
    const [ownerRows] = await pool.query<RowDataPacket[]>(
      "SELECT mobile, email FROM users WHERE id = ? LIMIT 1",
      [auth.user.sub]
    );
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "DOC_VIRUS_REJECTED",
      entityType: "tutor_documents",
      entityId: tutorId,
      newValue: { doc_type: docType, scanner: scan.scanner, detail: scan.detail },
      ipAddress: getClientIp(req),
    });
    if (ownerRows.length > 0) {
      await notifyUserWithRetry(pool, {
        userId: auth.user.sub,
        mobile: ownerRows[0].mobile || undefined,
        email: ownerRows[0].email || undefined,
        type: "VERIFICATION",
        title: "Document Upload Rejected (Security Scan)",
        body: `Your uploaded ${docType.replace(/_/g, " ")} file failed the security scan and was deleted before storage. Please scan your file and upload a clean copy.`,
      });
    }
    return apiError("DOCUMENT_VIRUS_DETECTED", "Upload rejected by virus scan.", 422);
  }

  const docId = uuidv7();
  const s3Key = buildPrivateDocKey(tutorId, originalName);
  // Only mark virus_scan_ok = 1 when ClamAV actually scanned and passed (never when skipped!).
  const virusScanOk = scan.scanner === "clamav" && scan.clean ? 1 : 0;
  // Blueprint §8.2 OCR Failure Fallback: without an automated OCR masking daemon,
  // route ID documents safely into MANUAL_REDACTION_REQUIRED for staff review.
  const initialStatus = ID_DOC_TYPES.has(docType)
    ? "MANUAL_REDACTION_REQUIRED"
    : virusScanOk === 1
    ? "VIRUS_SCAN_OK"
    : "PENDING";

  let savedToDisk = false;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Serialize doc-cap enforcement on tutor_profiles row to prevent concurrent uploads bypassing the 10-doc limit.
    await conn.query("SELECT id FROM tutor_profiles WHERE id = ? FOR UPDATE", [tutorId]);
    if (docType !== "OTHER") {
      const [[cnt]] = await conn.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM tutor_documents WHERE tutor_id = ? AND doc_type <> 'OTHER' AND status <> 'REJECTED'",
        [tutorId]
      );
      if (Number(cnt.cnt) >= 10) {
        await conn.rollback();
        return apiError("VALIDATION_ERROR", "Max 10 active verification documents per tutor allowed (§2.4).", 422);
      }
    }

    if (fileBuffer) {
      await savePrivateObject(s3Key, fileBuffer);
      savedToDisk = true;
    }

    // Supersede previous profile photo (`OTHER`) rows cleanly and delete their old files after commit.
    let supersededOtherKeys: string[] = [];
    if (docType === "OTHER") {
      const [oldOthers] = await conn.query<RowDataPacket[]>(
        "SELECT s3_key FROM tutor_documents WHERE tutor_id = ? AND doc_type = 'OTHER' AND status <> 'REJECTED'",
        [tutorId]
      );
      supersededOtherKeys = oldOthers.map((r) => String(r.s3_key));
      await conn.query(
        "UPDATE tutor_documents SET status = 'REJECTED' WHERE tutor_id = ? AND doc_type = 'OTHER' AND status <> 'REJECTED'",
        [tutorId]
      );
    }

    await conn.query(
      `INSERT INTO tutor_documents
         (id, tutor_id, doc_type, subject_id, s3_key, original_name, file_size_bytes, mime_type, virus_scan_ok, ocr_confidence, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        docId,
        tutorId,
        docType,
        docType === "SUBJECT_QUALIFICATION" ? subjectId : null,
        s3Key,
        originalName.slice(0, 255),
        fileSizeBytes ?? null,
        mimeType ?? null,
        virusScanOk,
        initialStatus,
      ]
    );
    const profileCompleteness = await recomputeTutorCompleteness(conn, tutorId);
    await conn.commit();
    for (const oldKey of supersededOtherKeys) {
      await deletePrivateObject(oldKey).catch(() => {});
    }

    return NextResponse.json(
      {
        document_id: docId,
        s3_key: s3Key,
        subject_id: docType === "SUBJECT_QUALIFICATION" ? subjectId : null,
        status: initialStatus,
        profile_completeness: profileCompleteness,
        scan,
      },
      { status: 201 }
    );
  } catch (err) {
    await conn.rollback();
    if (savedToDisk) {
      await deletePrivateObject(s3Key).catch(() => {});
    }
    console.error("[TUTOR:DOC_UPLOAD_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to store document. Please try again.", 500);
  } finally {
    conn.release();
  }
}
