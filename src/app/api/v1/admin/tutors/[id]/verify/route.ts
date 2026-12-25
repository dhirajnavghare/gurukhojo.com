import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { cacheInvalidatePrefix } from "@/lib/server/cache";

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

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ tutor_id: id, decision });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [tp] = await conn.query<RowDataPacket[]>("SELECT user_id FROM tutor_profiles WHERE id = ? LIMIT 1", [id]);
    if (tp.length === 0) {
      await conn.rollback();
      return apiError("TUTOR_NOT_FOUND", "Tutor not found.", 404);
    }
    const userId = tp[0].user_id;

    if (decision === "APPROVE") {
      await conn.query("UPDATE tutor_profiles SET is_verified = 1 WHERE id = ?", [id]);
      await conn.query("UPDATE users SET account_status = 'ACTIVE' WHERE id = ?", [userId]);
    } else if (decision === "WAITLIST") {
      await conn.query("UPDATE users SET account_status = 'WAITLIST' WHERE id = ?", [userId]);
    } else if (decision === "REJECT") {
      await conn.query("UPDATE users SET account_status = 'REJECTED' WHERE id = ?", [userId]);
    } else if (decision === "SUSPEND") {
      await conn.query("UPDATE users SET account_status = 'SUSPENDED' WHERE id = ?", [userId]);
    } else if (decision === "REINSTATE") {
      await conn.query("UPDATE users SET account_status = 'ACTIVE' WHERE id = ?", [userId]);
    }

    await conn.commit();
    cacheInvalidatePrefix("search:tutors:");
    await writeAuditLog({
      actorId: auth.user.sub,
      action: `TUTOR_${decision}`,
      entityType: "tutor_profiles",
      entityId: id,
      newValue: { reason: reason ?? null },
    });
    return NextResponse.json({ tutor_id: id, decision });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:TUTOR_VERIFY_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Verification action failed.", 500);
  } finally {
    conn.release();
  }
}
