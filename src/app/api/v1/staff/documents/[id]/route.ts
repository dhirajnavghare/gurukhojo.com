import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool } from "@/lib/db";
import { apiError, requireAuth, writeAuditLog } from "@/lib/server/auth";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, ["STAFF", "MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const { action, rejection_note } = (await req.json().catch(() => ({}))) as {
    action?: "lock" | "approve" | "reject";
    rejection_note?: string;
  };
  const pool = getMysqlPool();
  if (!pool) return NextResponse.json({ id, action });

  if (action === "lock") {
    await pool.query(
      "UPDATE tutor_documents SET redaction_locked_by = ? WHERE id = ? AND (redaction_locked_by IS NULL OR redaction_locked_by = ?)",
      [auth.user.sub, id, auth.user.sub]
    );
    return NextResponse.json({ id, locked_by: auth.user.sub });
  }
  if (action === "approve") {
    await pool.query(
      "UPDATE tutor_documents SET status = 'PENDING', redaction_locked_by = NULL, reviewed_by = ?, reviewed_at = NOW(3) WHERE id = ?",
      [auth.user.sub, id]
    );
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "DOC_MANUAL_REDACTION_APPROVED",
      entityType: "tutor_documents",
      entityId: id,
    });
    return NextResponse.json({ id, status: "PENDING" });
  }
  if (action === "reject") {
    await pool.query(
      "UPDATE tutor_documents SET status = 'REJECTED', redaction_locked_by = NULL, reviewed_by = ?, reviewed_at = NOW(3), rejection_note = ? WHERE id = ?",
      [auth.user.sub, rejection_note ?? null, id]
    );
    return NextResponse.json({ id, status: "REJECTED" });
  }
  return apiError("VALIDATION_ERROR", "action must be lock, approve, or reject.", 400);
}
