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
import { buildPermanentDocKey, movePrivateObject } from "@/lib/server/storage";
import { notifyUserWithRetry, recomputeTutorCompleteness } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";

/**
 * POST /api/v1/staff/documents/[id]
 * Scoped to DOC_VERIFICATION permission (§13.6). Supports 10-min stale lock takeover (§8.2)
 * and moves redacted files from staging to permanent private storage on `redact`/`approve`.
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
  const { action, rejection_note, redaction_applied } = (await req.json().catch(() => ({}))) as {
    action?: "lock" | "approve" | "redact" | "reject";
    rejection_note?: string;
    redaction_applied?: boolean;
  };
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id, action });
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
    // Atomically verify & claim the lock BEFORE moving any file on disk
    const [claimRes] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET redaction_locked_by = ?, redaction_locked_at = NOW(3)
       WHERE id = ? AND ${lockCondition}`,
      [auth.user.sub, id, auth.user.sub, isAdmin ? 1 : 0]
    );
    if (claimRes.affectedRows === 0) {
      return apiError("CONFLICT", "Document not found or locked by another staff member.", 409);
    }

    const [docRows] = await pool.query<RowDataPacket[]>(
      "SELECT s3_key FROM tutor_documents WHERE id = ? LIMIT 1",
      [id]
    );
    if (docRows.length === 0) return apiError("NOT_FOUND", "Document not found.", 404);
    const currentKey = String(docRows[0].s3_key);
    const permanentKey = buildPermanentDocKey(currentKey);
    const moved = await movePrivateObject(currentKey, permanentKey);

    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET status = 'PENDING', s3_key = ?, redaction_locked_by = NULL, redaction_locked_at = NULL,
           reviewed_by = ?, reviewed_at = NOW(3)
       WHERE id = ? AND redaction_locked_by = ?`,
      [moved ? permanentKey : currentKey, auth.user.sub, id, auth.user.sub]
    );
    if (res.affectedRows === 0) {
      if (moved) await movePrivateObject(permanentKey, currentKey);
      return apiError("CONFLICT", "Document lock lost during promotion. Please retry.", 409);
    }
    await writeAuditLog({
      actorId: auth.user.sub,
      action: action === "redact" ? "DOC_MANUAL_REDACTED" : "DOC_MANUAL_REDACTION_APPROVED",
      entityType: "tutor_documents",
      entityId: id,
      newValue: { redaction_applied: Boolean(redaction_applied), promoted_to_permanent: moved },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ id, status: "PENDING", promoted_to_permanent: moved });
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
