import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { requireFeatureEnabled } from "@/lib/server/config-service";
import { checkTutorRejectionLock } from "@/lib/server/fraud";
import { isTutorAtDensityCap, notifyMainAdmins } from "@/lib/server/governance";

/**
 * POST /api/v1/tutor/submit-for-verification
 * Enforces profile completeness (100%), repeated-rejection lock (§18.6),
 * density-cap Waitlist routing (§6.2, §13.4), and atomic status transition.
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const regBlock = await requireFeatureEnabled("tutor_registration");
  if (regBlock && !isDemoModeAllowed()) return regBlock;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ account_status: "UNDER_REVIEW", message: "Submitted (demo)" });
  }

  const [tpRows] = await pool.query<RowDataPacket[]>(
    `SELECT tp.id, tp.profile_completeness, u.account_status
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     WHERE tp.user_id = ? AND tp.deleted_at IS NULL AND u.deleted_at IS NULL
     LIMIT 1`,
    [auth.user.sub]
  );
  if (tpRows.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor profile not found.", 404);
  const currentStatus = String(tpRows[0].account_status);
  if (currentStatus !== "PENDING" && currentStatus !== "REJECTED") {
    return apiError(
      "CONFLICT",
      `Profiles in ${currentStatus} status cannot be re-submitted for verification.`,
      409
    );
  }
  const tutorId = tpRows[0].id;
  if (Number(tpRows[0].profile_completeness) < 100) {
    return apiError(
      "PROFILE_INCOMPLETE",
      `Complete all 4 wizard steps before submitting (current: ${tpRows[0].profile_completeness}%).`,
      422
    );
  }

  const rejectionCheck = await checkTutorRejectionLock(tutorId);
  if (rejectionCheck.blocked) {
    return apiError(
      "FORBIDDEN",
      "Account has been rejected 3 or more times and requires manual Main Admin review before resubmission.",
      403
    );
  }

  const atCap = await isTutorAtDensityCap(pool, tutorId);
  const nextStatus = atCap ? "WAITLIST" : "UNDER_REVIEW";
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [locked] = await conn.query<RowDataPacket[]>(
      "SELECT account_status FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
      [auth.user.sub]
    );
    if (locked.length === 0 || !["PENDING", "REJECTED"].includes(String(locked[0].account_status))) {
      await conn.rollback();
      return apiError("CONFLICT", "Account status changed concurrently; please refresh.", 409);
    }
    const [upd] = await conn.query<ResultSetHeader>(
      "UPDATE users SET account_status = ? WHERE id = ? AND account_status IN ('PENDING', 'REJECTED')",
      [nextStatus, auth.user.sub]
    );
    if (upd.affectedRows !== 1) {
      await conn.rollback();
      return apiError("CONFLICT", "Account status changed concurrently; please refresh.", 409);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "TUTOR_PROFILE_SUBMITTED",
    entityType: "tutor_profiles",
    entityId: tutorId,
    newValue: { account_status: nextStatus, at_density_cap: atCap },
    ipAddress: getClientIp(req),
  });
  await notifyMainAdmins(
    pool,
    atCap ? "Tutor Placed on Waitlist" : "New Tutor Verification Submission",
    `Tutor ${tutorId} moved to ${nextStatus}.`
  );
  return NextResponse.json({
    account_status: nextStatus,
    message: atCap
      ? "Density cap reached for your service area; profile placed on Waitlist."
      : "Profile submitted for Admin verification.",
  });
}
