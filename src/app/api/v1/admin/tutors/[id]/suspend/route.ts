import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { cacheInvalidatePrefix } from "@/lib/server/cache";
import { notifyUserWithRetry } from "@/lib/server/governance";

/** POST /api/v1/admin/tutors/[id]/suspend — Suspend or reinstate a tutor (§18.5.3). */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const { action = "SUSPEND", reason } = (await req.json().catch(() => ({}))) as {
    action?: "SUSPEND" | "REINSTATE";
    reason?: string;
  };
  if (action !== "SUSPEND" && action !== "REINSTATE") {
    return apiError("VALIDATION_ERROR", "action must be SUSPEND or REINSTATE.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ tutor_id: id, account_status: action === "SUSPEND" ? "SUSPENDED" : "ACTIVE" });
  }

  const [tp] = await pool.query<RowDataPacket[]>(
    `SELECT tp.user_id, u.mobile, u.email
     FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id
     WHERE tp.id = ? AND tp.deleted_at IS NULL LIMIT 1`,
    [id]
  );
  if (tp.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor not found.", 404);

  const nextStatus = action === "SUSPEND" ? "SUSPENDED" : "ACTIVE";
  await pool.query("UPDATE users SET account_status = ? WHERE id = ?", [nextStatus, tp[0].user_id]);
  if (action === "SUSPEND") {
    await pool.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [tp[0].user_id]);
  }
  cacheInvalidatePrefix("search:tutors:");

  await writeAuditLog({
    actorId: auth.user.sub,
    action: action === "SUSPEND" ? "TUTOR_SUSPENDED" : "TUTOR_REINSTATED",
    entityType: "tutor_profiles",
    entityId: id,
    newValue: { account_status: nextStatus, reason: reason ?? null },
    ipAddress: getClientIp(req),
  });

  await notifyUserWithRetry(pool, {
    userId: tp[0].user_id,
    mobile: tp[0].mobile,
    email: tp[0].email,
    type: "ALERT",
    title: action === "SUSPEND" ? "Account Suspended" : "Account Reinstated",
    body:
      action === "SUSPEND"
        ? `Your GuruKhojo account has been suspended${reason ? `: ${reason}` : ""}. Existing accepted leads stay visible.`
        : "Your GuruKhojo tutor account has been reinstated and is active again.",
  });

  return NextResponse.json({ tutor_id: id, account_status: nextStatus });
}
