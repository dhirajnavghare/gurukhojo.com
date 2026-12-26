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

const VALID_DECISIONS = new Set(["APPROVE", "WAITLIST", "REJECT", "SUSPEND", "REINSTATE"]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const { decision, reason } = (await req.json().catch(() => ({}))) as {
    decision?: string;
    reason?: string;
  };
  if (!decision || !VALID_DECISIONS.has(decision)) {
    return apiError("VALIDATION_ERROR", "Invalid decision value.", 400);
  }
  const cleanReason = typeof reason === "string" ? redactAadhaarDigits(reason.trim()).slice(0, 500) : "";
  if (decision === "REJECT" && !cleanReason) {
    return apiError("VALIDATION_ERROR", "A rejection reason is required (§15.4.2).", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ tutor_id: id, decision });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [tp] = await conn.query<RowDataPacket[]>(
      `SELECT tp.user_id, tp.profile_completeness, tp.is_verified, u.mobile, u.email, u.account_status
       FROM tutor_profiles tp
       JOIN users u ON u.id = tp.user_id
       WHERE tp.id = ? AND tp.deleted_at IS NULL AND u.deleted_at IS NULL
       LIMIT 1 FOR UPDATE`,
      [id]
    );
    if (tp.length === 0) {
      await conn.rollback();
      return apiError("TUTOR_NOT_FOUND", "Tutor not found.", 404);
    }
    const userId = tp[0].user_id;
    const currentStatus = String(tp[0].account_status);
    let finalDecision = decision;

    if (decision === "APPROVE") {
      if (!["PENDING", "UNDER_REVIEW", "WAITLIST", "REJECTED"].includes(currentStatus)) {
        await conn.rollback();
        return apiError("CONFLICT", `Cannot approve tutor in ${currentStatus} status.`, 409);
      }
      if (Number(tp[0].profile_completeness) < 100) {
        await conn.rollback();
        return apiError("PROFILE_INCOMPLETE", "Tutor profile must reach 100% completeness before approval.", 422);
      }
      const [[unredacted]] = await conn.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM tutor_documents WHERE tutor_id = ? AND status = 'MANUAL_REDACTION_REQUIRED'",
        [id]
      );
      if (Number(unredacted?.cnt ?? 0) > 0) {
        await conn.rollback();
        return apiError(
          "CONFLICT",
          "Complete manual ID redaction in /staff before approving this tutor.",
          409
        );
      }
      const capped = await isTutorAtDensityCap(conn, id);
      if (capped) {
        await conn.query("UPDATE users SET account_status = 'WAITLIST' WHERE id = ?", [userId]);
        finalDecision = "WAITLIST";
      } else {
        await conn.query("UPDATE tutor_profiles SET is_verified = 1 WHERE id = ?", [id]);
        await conn.query("UPDATE users SET account_status = 'ACTIVE' WHERE id = ?", [userId]);
      }
    } else if (decision === "WAITLIST") {
      if (currentStatus === "SUSPENDED") {
        await conn.rollback();
        return apiError("CONFLICT", "Cannot move a SUSPENDED tutor directly to WAITLIST. Reinstate first.", 409);
      }
      await conn.query("UPDATE tutor_profiles SET is_verified = 0 WHERE id = ?", [id]);
      await conn.query("UPDATE users SET account_status = 'WAITLIST' WHERE id = ?", [userId]);
      await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [userId]);
    } else if (decision === "REJECT") {
      if (currentStatus === "SUSPENDED") {
        await conn.rollback();
        return apiError("CONFLICT", "Cannot reject a SUSPENDED tutor. Manage suspension or delete instead.", 409);
      }
      await conn.query("UPDATE tutor_profiles SET is_verified = 0 WHERE id = ?", [id]);
      await conn.query("UPDATE users SET account_status = 'REJECTED' WHERE id = ?", [userId]);
    } else if (decision === "SUSPEND") {
      await conn.query("UPDATE users SET account_status = 'SUSPENDED' WHERE id = ?", [userId]);
      await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [userId]);
    } else if (decision === "REINSTATE") {
      if (currentStatus !== "SUSPENDED") {
        await conn.rollback();
        return apiError(
          "CONFLICT",
          "Only SUSPENDED tutors can be reinstated. Use APPROVE for pending or rejected tutors.",
          409
        );
      }
      if (Boolean(tp[0].is_verified)) {
        const capped = await isTutorAtDensityCap(conn, id);
        if (capped) {
          await conn.query("UPDATE users SET account_status = 'WAITLIST' WHERE id = ?", [userId]);
          finalDecision = "WAITLIST";
        } else {
          await conn.query("UPDATE users SET account_status = 'ACTIVE' WHERE id = ?", [userId]);
        }
      } else {
        const restored = Number(tp[0].profile_completeness) >= 100 ? "UNDER_REVIEW" : "PENDING";
        await conn.query("UPDATE users SET account_status = ? WHERE id = ?", [restored, userId]);
        finalDecision = restored;
      }
    }

    await conn.commit();
    cacheInvalidatePrefix("search:tutors:");
    await writeAuditLog({
      actorId: auth.user.sub,
      action: `TUTOR_${finalDecision}`,
      entityType: "tutor_profiles",
      entityId: id,
      newValue: { reason: cleanReason || null },
      ipAddress: getClientIp(req),
    });

    await notifyUserWithRetry(pool, {
      userId,
      mobile: tp[0].mobile,
      email: tp[0].email,
      type: "VERIFICATION",
      title: `Profile Verification: ${finalDecision}`,
      body: `Your GuruKhojo tutor profile status is now ${finalDecision}${cleanReason ? ` — ${cleanReason}` : ""}.`,
    });

    return NextResponse.json({ tutor_id: id, decision: finalDecision });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:TUTOR_VERIFY_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Verification action failed.", 500);
  } finally {
    conn.release();
  }
}
