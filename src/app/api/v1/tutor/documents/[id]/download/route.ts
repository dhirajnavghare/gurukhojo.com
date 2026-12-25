import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";
import { readPrivateObject } from "@/lib/server/storage";

/**
 * GET /api/v1/tutor/documents/[id]/download
 * Authorized download stream for private documents stored outside public/.
 * Accessible only to the owning TUTOR, MAIN_ADMIN, or STAFF with DOC_VERIFICATION permission.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, ["TUTOR", "STAFF", "MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return apiError("NOT_FOUND", "Document not stored in demo mode.", 404);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT td.id, td.s3_key, td.original_name, td.mime_type, tp.user_id
     FROM tutor_documents td
     JOIN tutor_profiles tp ON tp.id = td.tutor_id
     WHERE td.id = ? LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("NOT_FOUND", "Document not found.", 404);
  const doc = rows[0];

  if (auth.user.role === "TUTOR" && doc.user_id !== auth.user.sub) {
    return apiError("FORBIDDEN", "You can only access your own documents.", 403);
  }
  if (auth.user.role === "STAFF") {
    const [perm] = await pool.query<RowDataPacket[]>(
      "SELECT module_key FROM staff_permissions WHERE user_id = ? AND module_key = 'DOC_VERIFICATION' LIMIT 1",
      [auth.user.sub]
    );
    if (perm.length === 0) {
      return apiError("FORBIDDEN", "Missing DOC_VERIFICATION permission.", 403);
    }
  }

  const bytes = await readPrivateObject(doc.s3_key);
  if (!bytes) return apiError("NOT_FOUND", "Stored file object not found.", 404);

  const safeName = String(doc.original_name || "document").replace(/[^a-zA-Z0-9._-]/g, "_");
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": doc.mime_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
