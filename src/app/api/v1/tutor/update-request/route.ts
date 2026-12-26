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
import { notifyMainAdmins } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";
import { checkRateLimit } from "@/lib/server/rate-limit";

const ALLOWED_FIELDS = new Set(["stream", "subjects", "classes", "educational_documents"]);

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const rl = checkRateLimit(`upd_req:${auth.user.sub}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", `Maximum 10 update requests per hour. Retry in ${rl.retryAfterSecs}s.`, 429);
  }
  const { field_name, new_value, reason } = (await req.json().catch(() => ({}))) as {
    field_name?: string;
    new_value?: unknown;
    reason?: string;
  };
  const cleanReason =
    typeof reason === "string" ? redactAadhaarDigits(reason.trim()).slice(0, 500) : "";
  if (!field_name || !ALLOWED_FIELDS.has(field_name) || new_value === undefined || !cleanReason) {
    return apiError(
      "VALIDATION_ERROR",
      "Valid locked field_name (stream, subjects, classes, educational_documents), new_value, and reason are required.",
      400
    );
  }
  const safeVal =
    typeof new_value === "string"
      ? redactAadhaarDigits(new_value.trim()).slice(0, 500)
      : new_value;
  const serialized = redactAadhaarDigits(JSON.stringify(safeVal));
  if (serialized.length > 4096) {
    return apiError("VALIDATION_ERROR", "new_value payload exceeds maximum allowed size (4 KB).", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), status: "PENDING" });
  }

  const [tp] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM tutor_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [auth.user.sub]
  );
  if (tp.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor not found.", 404);

  const id = uuidv7();
  await pool.query(
    `INSERT INTO profile_change_requests (id, tutor_id, field_name, new_value, reason, status)
     VALUES (?, ?, ?, ?, ?, 'PENDING')`,
    [id, tp[0].id, field_name, serialized, cleanReason]
  );
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "UPDATE_REQUEST_SUBMITTED",
    entityType: "profile_change_requests",
    entityId: id,
    newValue: { field_name, reason: cleanReason },
    ipAddress: getClientIp(req),
  });
  await notifyMainAdmins(
    pool,
    "New Profile Update Request",
    `Tutor requested updating locked field "${field_name}".`,
    { update_request_id: id }
  );
  return NextResponse.json({ id, status: "PENDING" }, { status: 201 });
}
