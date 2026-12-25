import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["STAFF", "MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const { action, rejection_note } = (await req.json().catch(() => ({}))) as {
    action?: "lock" | "approve" | "reject";
    rejection_note?: string;
  };
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id, action });
  }

  const isAdmin = auth.user.role === "MAIN_ADMIN";

  if (action === "lock") {
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET redaction_locked_by = ?
       WHERE id = ? AND (redaction_locked_by IS NULL OR redaction_locked_by = ? OR ? = 1)`,
      [auth.user.sub, id, auth.user.sub, isAdmin ? 1 : 0]
    );
    if (res.affectedRows === 0) {
      return apiError("CONFLICT", "Document not found or locked by another staff member.", 409);
    }
    return NextResponse.json({ id, locked_by: auth.user.sub });
  }
  if (action === "approve") {
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET status = 'PENDING', redaction_locked_by = NULL, reviewed_by = ?, reviewed_at = NOW(3)
       WHERE id = ? AND (redaction_locked_by IS NULL OR redaction_locked_by = ? OR ? = 1)`,
      [auth.user.sub, id, auth.user.sub, isAdmin ? 1 : 0]
    );
    if (res.affectedRows === 0) {
      return apiError("CONFLICT", "Document is locked by another staff member.", 409);
    }
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "DOC_MANUAL_REDACTION_APPROVED",
      entityType: "tutor_documents",
      entityId: id,
    });
    return NextResponse.json({ id, status: "PENDING" });
  }
  if (action === "reject") {
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET status = 'REJECTED', redaction_locked_by = NULL, reviewed_by = ?, reviewed_at = NOW(3), rejection_note = ?
       WHERE id = ? AND (redaction_locked_by IS NULL OR redaction_locked_by = ? OR ? = 1)`,
      [auth.user.sub, rejection_note ?? null, id, auth.user.sub, isAdmin ? 1 : 0]
    );
    if (res.affectedRows === 0) {
      return apiError("CONFLICT", "Document is locked by another staff member.", 409);
    }
    return NextResponse.json({ id, status: "REJECTED" });
  }
  return apiError("VALIDATION_ERROR", "action must be lock, approve, or reject.", 400);
}
