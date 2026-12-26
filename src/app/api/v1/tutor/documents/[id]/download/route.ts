import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  hmacKeyedHash,
  isAgencyScopedStaff,
  isDemoModeAllowed,
  requireAuth,
  safeEqual,
  writeAuditLog,
} from "@/lib/server/auth";
import { readPrivateObject } from "@/lib/server/storage";

const SIGNED_URL_TTL_SECONDS = 300;

/**
 * GET /api/v1/tutor/documents/[id]/download
 * Authorized download stream for private documents stored outside public/.
 * - Enforces §16.1 Admin-only visibility: strictly blocks AGENCY:<id> staff & other tutors.
 * - Supports `?mode=url` to issue a 5-minute HMAC-signed download URL bound to the viewer.
 * - Supports signed URL verification (`?uid=&exp=&sig=`) while still re-checking DB auth/revocation.
 * - Writes an immutable `DOC_ACCESSED` audit log on every file download.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const pool = getMysqlPool();
  if (!pool) {
    const auth = await requireAuth(req, ["TUTOR", "STAFF", "MAIN_ADMIN"]);
    if ("error" in auth) return auth.error;
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return apiError("NOT_FOUND", "Document not stored in demo mode.", 404);
  }

  const sp = req.nextUrl.searchParams;
  const signedUid = sp.get("uid");
  const signedExp = sp.get("exp");
  const signedSig = sp.get("sig");

  let actorId: string;
  let actorRole: string;
  let sessionJti: string | null = null;
  const signedJti = sp.get("jti");
  if (signedUid || signedExp || signedSig || signedJti) {
    if (!signedUid || !signedExp || !signedSig) {
      return apiError("FORBIDDEN", "Invalid signed document URL.", 403);
    }
    const expMs = Number(signedExp);
    if (!Number.isFinite(expMs) || expMs <= Date.now() || expMs > Date.now() + 10 * 60_000) {
      return apiError("FORBIDDEN", "Signed document URL has expired.", 403);
    }
    const expectedSig = signedJti
      ? hmacKeyedHash(`doc-dl:${id}:${signedUid}:${signedExp}:${signedJti}`)
      : hmacKeyedHash(`doc-dl:${id}:${signedUid}:${signedExp}`);
    if (!safeEqual(signedSig, expectedSig)) {
      return apiError("FORBIDDEN", "Invalid signed document URL signature.", 403);
    }
    if (signedJti) {
      const [sRows] = await pool.query<RowDataPacket[]>(
        `SELECT id FROM sessions
         WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > NOW(3)
         LIMIT 1`,
        [hmacKeyedHash(`session-jti:${signedJti}`), signedUid]
      );
      if (sRows.length === 0) {
        return apiError("FORBIDDEN", "Session expired or revoked.", 403);
      }
    }
    const [uRows] = await pool.query<RowDataPacket[]>(
      "SELECT id, role, account_status, deleted_at FROM users WHERE id = ? LIMIT 1",
      [signedUid]
    );
    if (
      uRows.length === 0 ||
      uRows[0].deleted_at !== null ||
      uRows[0].account_status === "SUSPENDED" ||
      !["TUTOR", "STAFF", "MAIN_ADMIN"].includes(String(uRows[0].role))
    ) {
      return apiError("FORBIDDEN", "Document access denied.", 403);
    }
    actorId = String(uRows[0].id);
    actorRole = String(uRows[0].role);
  } else {
    const auth = await requireAuth(req, ["TUTOR", "STAFF", "MAIN_ADMIN"]);
    if ("error" in auth) return auth.error;
    actorId = auth.user.sub;
    actorRole = auth.user.role;
    sessionJti = auth.user.jti || null;
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT td.id, td.doc_type, td.s3_key, td.original_name, td.mime_type, tp.user_id, tp.deleted_at AS tutor_deleted_at
     FROM tutor_documents td
     JOIN tutor_profiles tp ON tp.id = td.tutor_id
     WHERE td.id = ? LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("NOT_FOUND", "Document not found.", 404);
  const doc = rows[0];

  if (actorRole === "TUTOR" && (doc.user_id !== actorId || doc.tutor_deleted_at !== null)) {
    return apiError("FORBIDDEN", "You can only access your own active documents.", 403);
  }
  if (actorRole === "STAFF") {
    if (await isAgencyScopedStaff(pool, actorId)) {
      return apiError(
        "FORBIDDEN",
        "Tutor ID and educational documents are restricted to platform administrators and the owning tutor.",
        403
      );
    }
    const [perm] = await pool.query<RowDataPacket[]>(
      "SELECT module_key FROM staff_permissions WHERE user_id = ? AND module_key = 'DOC_VERIFICATION' LIMIT 1",
      [actorId]
    );
    if (perm.length === 0) {
      return apiError("FORBIDDEN", "Missing DOC_VERIFICATION permission.", 403);
    }
  }

  if (sp.get("mode") === "url") {
    const exp = Date.now() + SIGNED_URL_TTL_SECONDS * 1000;
    const jtiPart = sessionJti || "";
    const sig = jtiPart
      ? hmacKeyedHash(`doc-dl:${id}:${actorId}:${exp}:${jtiPart}`)
      : hmacKeyedHash(`doc-dl:${id}:${actorId}:${exp}`);
    const jtiQs = jtiPart ? `&jti=${encodeURIComponent(jtiPart)}` : "";
    return NextResponse.json({
      url: `/api/v1/tutor/documents/${encodeURIComponent(id)}/download?uid=${encodeURIComponent(actorId)}&exp=${exp}${jtiQs}&sig=${sig}`,
      expires_at: new Date(exp).toISOString(),
      expires_in_seconds: SIGNED_URL_TTL_SECONDS,
    });
  }

  const bytes = await readPrivateObject(doc.s3_key);
  if (!bytes) return apiError("NOT_FOUND", "Stored file object not found.", 404);

  await writeAuditLog({
    actorId,
    action: "DOC_ACCESSED",
    entityType: "tutor_documents",
    entityId: id,
    newValue: { doc_type: doc.doc_type, role: actorRole, signed: Boolean(signedSig) },
    ipAddress: getClientIp(req),
  });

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
