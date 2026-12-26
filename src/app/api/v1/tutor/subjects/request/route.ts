import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, getClientIp, isDemoModeAllowed, isSameOriginRequest, requireAuth, writeAuditLog } from "@/lib/server/auth";
import { notifyMainAdmins } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";
import { checkRateLimit } from "@/lib/server/rate-limit";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const rl = checkRateLimit(`subj_req:${auth.user.sub}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", `Maximum 10 subject requests per hour. Retry in ${rl.retryAfterSecs}s.`, 429);
  }
  const { requested_name, level_id, reason } = (await req.json().catch(() => ({}))) as {
    requested_name?: string;
    level_id?: string;
    reason?: string;
  };
  const cleanName = typeof requested_name === "string" ? redactAadhaarDigits(requested_name.trim()) : "";
  if (!cleanName || cleanName.length > 120) {
    return apiError("VALIDATION_ERROR", "requested_name (1-120 chars) is required.", 400);
  }
  const cleanLevelId = typeof level_id === "string" && level_id.trim() ? level_id.trim() : null;
  const cleanReason =
    typeof reason === "string" && reason.trim()
      ? redactAadhaarDigits(reason.trim()).slice(0, 500)
      : null;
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
  if (cleanLevelId) {
    const [lvRows] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM levels WHERE id = ? AND deleted_at IS NULL LIMIT 1",
      [cleanLevelId]
    );
    if (lvRows.length === 0) {
      return apiError("VALIDATION_ERROR", "Selected level_id does not exist.", 400);
    }
  }

  const id = uuidv7();
  await pool.query(
    `INSERT INTO subject_addition_requests (id, tutor_id, requested_name, level_id, reason, status)
     VALUES (?, ?, ?, ?, ?, 'PENDING')`,
    [id, tp[0].id, cleanName, cleanLevelId, cleanReason]
  );
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "SUBJECT_REQUEST_SUBMITTED",
    entityType: "subject_addition_requests",
    entityId: id,
    newValue: { requested_name: cleanName },
    ipAddress: getClientIp(req),
  });
  await notifyMainAdmins(
    pool,
    "New Subject Addition Request",
    `Tutor requested adding "${cleanName}".`,
    { subject_request_id: id }
  );
  return NextResponse.json({ id, status: "PENDING" }, { status: 201 });
}
