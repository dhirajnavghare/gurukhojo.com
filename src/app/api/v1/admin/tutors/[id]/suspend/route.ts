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
import { isTutorAtDensityCap, notifyUserWithRetry } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";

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
    action?: "SUSPEND" | "REINSTATE" | "MARK_BUSY" | "MARK_AVAILABLE" | "RESET_PENALTY";
    reason?: string;
  };
  if (
    action !== "SUSPEND" &&
    action !== "REINSTATE" &&
    action !== "MARK_BUSY" &&
    action !== "MARK_AVAILABLE" &&
    action !== "RESET_PENALTY"
  ) {
    return apiError(
      "VALIDATION_ERROR",
      "action must be SUSPEND, REINSTATE, MARK_BUSY, MARK_AVAILABLE, or RESET_PENALTY.",
      400
    );
  }

  const cleanReason =
    typeof reason === "string" && reason.trim()
      ? redactAadhaarDigits(reason.trim()).slice(0, 500)
      : null;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({
      tutor_id: id,
      ...(action === "RESET_PENALTY"
        ? { response_penalty_active: false, consecutive_ignores: 0 }
        : action === "MARK_BUSY" || action === "MARK_AVAILABLE"
        ? { availability_status: action === "MARK_BUSY" ? "BUSY" : "AVAILABLE" }
        : { account_status: action === "SUSPEND" ? "SUSPENDED" : "ACTIVE" }),
    });
  }

  const conn = await pool.getConnection();
  let tp: RowDataPacket[];
  let nextStatus = "SUSPENDED";
  try {
    await conn.beginTransaction();
    const [locked] = await conn.query<RowDataPacket[]>(
      `SELECT tp.user_id, tp.is_verified, tp.profile_completeness, tp.availability_status,
              tp.consecutive_ignores, tp.response_penalty_active,
              u.account_status, u.mobile, u.email
       FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id
       WHERE tp.id = ? AND tp.deleted_at IS NULL AND u.deleted_at IS NULL LIMIT 1 FOR UPDATE`,
      [id]
    );
    if (locked.length === 0) {
      await conn.rollback();
      return apiError("TUTOR_NOT_FOUND", "Tutor not found.", 404);
    }
    tp = locked;

    if (action === "RESET_PENALTY") {
      await conn.query(
        `UPDATE tutor_profiles
         SET consecutive_ignores = 0, penalty_expires_at = NULL, response_penalty_active = 0
         WHERE id = ?`,
        [id]
      );
      await conn.query(
        "UPDATE tutor_metrics SET response_penalty_active = 0 WHERE tutor_id = ?",
        [id]
      );
      await conn.commit();
      cacheInvalidatePrefix("search:tutors:");
      await writeAuditLog({
        actorId: auth.user.sub,
        action: "TUTOR_PENALTY_RESET",
        entityType: "tutor_profiles",
        entityId: id,
        oldValue: {
          consecutive_ignores: Number(tp[0].consecutive_ignores ?? 0),
          response_penalty_active: Boolean(tp[0].response_penalty_active),
        },
        newValue: { consecutive_ignores: 0, response_penalty_active: false, reason: cleanReason },
        ipAddress: getClientIp(req),
      });
      return NextResponse.json({
        tutor_id: id,
        consecutive_ignores: 0,
        response_penalty_active: false,
      });
    }

    if (action === "MARK_BUSY" || action === "MARK_AVAILABLE") {
      const nextAvail = action === "MARK_BUSY" ? "BUSY" : "AVAILABLE";
      await conn.query(
        "UPDATE tutor_profiles SET availability_status = ?, busy_since = IF(? = 'BUSY', NOW(3), NULL) WHERE id = ?",
        [nextAvail, nextAvail, id]
      );
      await conn.commit();
      cacheInvalidatePrefix("search:tutors:");
      await writeAuditLog({
        actorId: auth.user.sub,
        action: nextAvail === "BUSY" ? "ADMIN_MARKED_TUTOR_BUSY" : "ADMIN_MARKED_TUTOR_AVAILABLE",
        entityType: "tutor_profiles",
        entityId: id,
        oldValue: { availability_status: tp[0].availability_status },
        newValue: { availability_status: nextAvail, reason: cleanReason },
        ipAddress: getClientIp(req),
      });
      return NextResponse.json({ tutor_id: id, availability_status: nextAvail });
    }

    if (action === "REINSTATE") {
      if (String(tp[0].account_status) !== "SUSPENDED") {
        await conn.rollback();
        return apiError(
          "CONFLICT",
          "Only SUSPENDED tutors can be reinstated. Use the verification queue to approve pending or rejected tutors.",
          409
        );
      }
      if (Boolean(tp[0].is_verified)) {
        const capped = await isTutorAtDensityCap(pool, id);
        nextStatus = capped ? "WAITLIST" : "ACTIVE";
      } else {
        nextStatus = Number(tp[0].profile_completeness) >= 100 ? "UNDER_REVIEW" : "PENDING";
      }
    }
    await conn.query("UPDATE users SET account_status = ? WHERE id = ?", [nextStatus, tp[0].user_id]);
    if (action === "SUSPEND") {
      await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [tp[0].user_id]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  cacheInvalidatePrefix("search:tutors:");

  await writeAuditLog({
    actorId: auth.user.sub,
    action: action === "SUSPEND" ? "TUTOR_SUSPENDED" : "TUTOR_REINSTATED",
    entityType: "tutor_profiles",
    entityId: id,
    oldValue: { account_status: tp[0].account_status },
    newValue: { account_status: nextStatus, reason: cleanReason },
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
        ? `Your GuruKhojo account has been suspended${cleanReason ? `: ${cleanReason}` : ""}. Existing accepted leads stay visible.`
        : "Your GuruKhojo tutor account has been reinstated and is active again.",
  });

  return NextResponse.json({ tutor_id: id, account_status: nextStatus });
}
