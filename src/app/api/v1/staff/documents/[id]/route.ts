import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isAgencyScopedStaff,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireStaffPermission,
  writeAuditLog,
} from "@/lib/server/auth";
import {
  buildPermanentDocKey,
  deletePrivateObject,
  movePrivateObject,
  savePrivateObject,
} from "@/lib/server/storage";
import { notifyUserWithRetry, recomputeTutorCompleteness } from "@/lib/server/governance";
import { redactAadhaarDigits, scanBufferWithClamAV } from "@/lib/server/integrations";
import { detectMagicBytes } from "@/lib/server/matching-utils";
import { checkUploadContentLength, readBoundedJson } from "@/lib/server/request-guards";

/**
 * POST /api/v1/staff/documents/[id]
 * Scoped to DOC_VERIFICATION permission (§13.6). Supports 10-min stale lock takeover (§8.2).
 * Accepts multipart/form-data with `redacted_file` to replace raw staging bytes with a genuinely
 * redacted file before promotion, deleting the unredacted staging copy only after commit.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireStaffPermission(req, "DOC_VERIFICATION");
  if ("error" in auth) return auth.error;
  const { id } = await context.params;

  const contentType = req.headers.get("content-type") || "";
  let action: "lock" | "approve" | "redact" | "reject" | undefined;
  let rejection_note: string | undefined;
  let redaction_applied = false;
  let external_redaction_confirmed = false;
  let redactedBuffer: Buffer | null = null;
  let redactedMime: string | null = null;

  if (contentType.includes("multipart/form-data")) {
    const oversized = checkUploadContentLength(req);
    if (oversized) return oversized;
    const formData = await req.formData().catch(() => null);
    if (!formData) return apiError("VALIDATION_ERROR", "Invalid multipart form data.", 400);
    const rawAction = String(formData.get("action") || "redact");
    if (rawAction !== "redact" && rawAction !== "approve") {
      return apiError("VALIDATION_ERROR", "Multipart action must be redact or approve.", 400);
    }
    action = rawAction;
    redaction_applied = true;
    const file = formData.get("redacted_file");
    if (!(file instanceof File)) {
      return apiError("VALIDATION_ERROR", "redacted_file is required for multipart redaction.", 400);
    }
    if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
      return apiError("VALIDATION_ERROR", "Redacted file must be between 1 byte and 10 MB.", 400);
    }
    redactedBuffer = Buffer.from(await file.arrayBuffer());
    redactedMime = detectMagicBytes(redactedBuffer);
    if (!redactedMime) {
      return apiError("VALIDATION_ERROR", "Redacted file must be a valid JPEG, PNG, or PDF.", 400);
    }
  } else {
    const parsedJson = await readBoundedJson<{
      action?: "lock" | "approve" | "redact" | "reject";
      rejection_note?: string;
      redaction_applied?: boolean;
      external_redaction_confirmed?: boolean;
    }>(req);
    if ("error" in parsedJson) return parsedJson.error;
    const json = parsedJson.data;
    action = json.action;
    rejection_note = json.rejection_note;
    redaction_applied = Boolean(json.redaction_applied);
    external_redaction_confirmed = Boolean(json.external_redaction_confirmed);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id, action, redacted_bytes_saved: Boolean(redactedBuffer) });
  }

  const isAdmin = auth.user.role === "MAIN_ADMIN";
  // §16.1 Admin-only document visibility: agency-scoped staff cannot view or act on tutor ID/edu documents
  if (!isAdmin && (await isAgencyScopedStaff(pool, auth.user.sub))) {
    return apiError(
      "FORBIDDEN",
      "Tutor ID and verification documents are restricted to platform administrators and platform staff.",
      403
    );
  }
  const lockCondition =
    "(redaction_locked_by IS NULL OR redaction_locked_by = ? OR ? = 1 OR COALESCE(redaction_locked_at, updated_at) < DATE_SUB(NOW(3), INTERVAL 10 MINUTE))";

  if (action === "lock") {
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET redaction_locked_by = ?, redaction_locked_at = NOW(3)
       WHERE id = ? AND ${lockCondition}`,
      [auth.user.sub, id, auth.user.sub, isAdmin ? 1 : 0]
    );
    if (res.affectedRows === 0) {
      return apiError("CONFLICT", "Document not found or locked by another staff member.", 409);
    }
    return NextResponse.json({ id, locked_by: auth.user.sub });
  }
  if (action === "approve" || action === "redact") {
    if (action === "redact" && !redactedBuffer && !external_redaction_confirmed) {
      return apiError(
        "VALIDATION_ERROR",
        "Upload the flattened redacted_file (multipart/form-data) so raw ID digits are actually replaced before promotion.",
        400
      );
    }
    if (redactedBuffer) {
      const scan = await scanBufferWithClamAV(redactedBuffer);
      if (!scan.clean) {
        return apiError("DOCUMENT_VIRUS_DETECTED", "Redacted upload rejected by virus scan.", 422);
      }
    }

    // Atomically verify allowed source status & claim the lock BEFORE modifying any file on disk
    const [claimRes] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET redaction_locked_by = ?, redaction_locked_at = NOW(3)
       WHERE id = ? AND status IN ('MANUAL_REDACTION_REQUIRED', 'PENDING', 'VIRUS_SCAN_OK') AND ${lockCondition}`,
      [auth.user.sub, id, auth.user.sub, isAdmin ? 1 : 0]
    );
    if (claimRes.affectedRows === 0) {
      return apiError("CONFLICT", "Document not found, locked by another staff member, or not eligible for promotion.", 409);
    }

    const [docRows] = await pool.query<RowDataPacket[]>(
      "SELECT s3_key, status FROM tutor_documents WHERE id = ? LIMIT 1",
      [id]
    );
    if (docRows.length === 0) return apiError("NOT_FOUND", "Document not found.", 404);
    if (
      docRows[0].status === "MANUAL_REDACTION_REQUIRED" &&
      !redactedBuffer &&
      !external_redaction_confirmed
    ) {
      await pool
        .query("UPDATE tutor_documents SET redaction_locked_by = NULL, redaction_locked_at = NULL WHERE id = ? AND redaction_locked_by = ?", [id, auth.user.sub])
        .catch(() => {});
      return apiError(
        "VALIDATION_ERROR",
        "MANUAL_REDACTION_REQUIRED documents cannot be promoted without uploading a redacted_file or confirming external redaction.",
        400
      );
    }
    const currentKey = String(docRows[0].s3_key);
    const basePermanentKey = buildPermanentDocKey(currentKey);
    // Write to a fresh key when re-redacting an already-permanent doc so DB rollback never deletes the only copy.
    const targetPermanentKey =
      redactedBuffer && currentKey === basePermanentKey
        ? `${basePermanentKey.replace(/\.[^/.]+$/, "")}_v${Date.now()}${basePermanentKey.match(/\.[^/.]+$/)?.[0] || ""}`
        : basePermanentKey;
    let savedRedacted = false;
    let moved = false;

    if (redactedBuffer) {
      await savePrivateObject(targetPermanentKey, redactedBuffer);
      savedRedacted = true;
    } else if (currentKey !== targetPermanentKey) {
      moved = await movePrivateObject(currentKey, targetPermanentKey);
      if (!moved) {
        await pool
          .query("UPDATE tutor_documents SET redaction_locked_by = NULL, redaction_locked_at = NULL WHERE id = ? AND redaction_locked_by = ?", [id, auth.user.sub])
          .catch(() => {});
        return apiError("STORAGE_ERROR", "Failed to promote document out of staging storage.", 500);
      }
    }

    const nextKey = savedRedacted || moved ? targetPermanentKey : currentKey;
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET status = 'PENDING',
           s3_key = ?,
           mime_type = COALESCE(?, mime_type),
           file_size_bytes = COALESCE(?, file_size_bytes),
           redaction_locked_by = NULL,
           redaction_locked_at = NULL,
           reviewed_by = ?,
           reviewed_at = NOW(3)
       WHERE id = ? AND redaction_locked_by = ?`,
      [
        nextKey,
        redactedMime,
        redactedBuffer ? redactedBuffer.length : null,
        auth.user.sub,
        id,
        auth.user.sub,
      ]
    );
    if (res.affectedRows === 0) {
      if (savedRedacted && targetPermanentKey !== currentKey) await deletePrivateObject(targetPermanentKey);
      else if (moved) await movePrivateObject(targetPermanentKey, currentKey);
      return apiError("CONFLICT", "Document lock lost during promotion. Please retry.", 409);
    }
    // Only delete old staging/previous object AFTER DB commits the new key!
    if (savedRedacted && currentKey !== targetPermanentKey) {
      await deletePrivateObject(currentKey);
    }
    await writeAuditLog({
      actorId: auth.user.sub,
      action: action === "redact" ? "DOC_MANUAL_REDACTED" : "DOC_MANUAL_REDACTION_APPROVED",
      entityType: "tutor_documents",
      entityId: id,
      newValue: {
        redaction_applied: Boolean(redaction_applied || savedRedacted),
        redacted_bytes_replaced: savedRedacted,
        promoted_to_permanent: savedRedacted || moved,
      },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({
      id,
      status: "PENDING",
      redacted_bytes_replaced: savedRedacted,
      promoted_to_permanent: savedRedacted || moved,
    });
  }
  if (action === "reject") {
    if (rejection_note !== undefined && (typeof rejection_note !== "string" || rejection_note.length > 500)) {
      return apiError("VALIDATION_ERROR", "rejection_note must be up to 500 characters.", 400);
    }
    const safeRejectionNote =
      typeof rejection_note === "string" && rejection_note.trim()
        ? redactAadhaarDigits(rejection_note.trim())
        : null;
    const [docRows] = await pool.query<RowDataPacket[]>(
      `SELECT td.tutor_id, td.original_name, tp.user_id, u.mobile, u.email
       FROM tutor_documents td
       JOIN tutor_profiles tp ON tp.id = td.tutor_id
       JOIN users u ON u.id = tp.user_id
       WHERE td.id = ? LIMIT 1`,
      [id]
    );
    if (docRows.length === 0) return apiError("NOT_FOUND", "Document not found.", 404);
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET status = 'REJECTED', redaction_locked_by = NULL, redaction_locked_at = NULL,
           reviewed_by = ?, reviewed_at = NOW(3), rejection_note = ?
       WHERE id = ? AND ${lockCondition}`,
      [auth.user.sub, safeRejectionNote, id, auth.user.sub, isAdmin ? 1 : 0]
    );
    if (res.affectedRows === 0) {
      return apiError("CONFLICT", "Document is locked by another staff member.", 409);
    }
    await recomputeTutorCompleteness(pool, String(docRows[0].tutor_id));
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "DOC_MANUAL_REJECTED",
      entityType: "tutor_documents",
      entityId: id,
      newValue: { rejection_note: safeRejectionNote },
      ipAddress: getClientIp(req),
    });
    await notifyUserWithRetry(pool, {
      userId: docRows[0].user_id,
      mobile: docRows[0].mobile,
      email: docRows[0].email,
      type: "VERIFICATION",
      title: "Document Rejected — Please Re-Upload",
      body: `Your document "${docRows[0].original_name}" was rejected${safeRejectionNote ? `: ${safeRejectionNote}` : ""}.`,
    });
    return NextResponse.json({ id, status: "REJECTED" });
  }
  return apiError("VALIDATION_ERROR", "action must be lock, redact, approve, or reject.", 400);
}
