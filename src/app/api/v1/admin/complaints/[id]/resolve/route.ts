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
import { cacheInvalidatePrefix } from "@/lib/server/cache";
import { getNumericSetting, notifyMainAdmins, notifyUserWithRetry } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";

const OUTCOMES = new Set(["RESOLVED_NO_ACTION", "WARNING_ISSUED", "SUSPENDED", "CLOSED"]);

/**
 * POST /api/v1/admin/complaints/[id]/resolve — Main Admin resolves complaint (§14.2–§14.3).
 * Enforces verified-only automated suspension threshold (`complaint_suspension_threshold`).
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const { status, is_verified = false, resolution_note } = (await req
    .json()
    .catch(() => ({}))) as {
    status?: string;
    is_verified?: boolean;
    resolution_note?: string;
  };
  if (!status || !OUTCOMES.has(status)) {
    return apiError(
      "VALIDATION_ERROR",
      "status must be RESOLVED_NO_ACTION, WARNING_ISSUED, SUSPENDED, or CLOSED.",
      400
    );
  }
  if (
    resolution_note !== undefined &&
    (typeof resolution_note !== "string" || resolution_note.length > 1000)
  ) {
    return apiError("VALIDATION_ERROR", "resolution_note must be a string up to 1000 characters.", 400);
  }
  if (typeof is_verified !== "boolean") {
    return apiError("VALIDATION_ERROR", "is_verified must be a boolean.", 400);
  }
  const cleanNote =
    typeof resolution_note === "string" && resolution_note.trim()
      ? redactAadhaarDigits(resolution_note.trim()).slice(0, 1000)
      : null;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id, status, is_verified, auto_suspended: false });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT c.id, c.status AS current_status, c.against_tutor_id, tp.user_id, u.mobile, u.email
       FROM complaints c
       JOIN tutor_profiles tp ON tp.id = c.against_tutor_id
       JOIN users u ON u.id = tp.user_id
       WHERE c.id = ? AND c.deleted_at IS NULL FOR UPDATE`,
      [id]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Complaint not found.", 404);
    }
    const row = rows[0];
    if (row.current_status !== "OPEN" && row.current_status !== "UNDER_REVIEW") {
      await conn.rollback();
      return apiError("CONFLICT", `Complaint is already resolved (${row.current_status}).`, 409);
    }

    await conn.query(
      `UPDATE complaints
       SET status = ?, is_verified = ?, resolution_note = ?, reviewed_by = ?, reviewed_at = NOW(3)
       WHERE id = ?`,
      [status, is_verified ? 1 : 0, cleanNote, auth.user.sub, id]
    );

    if (status === "WARNING_ISSUED") {
      await conn.query(
        "INSERT INTO tutor_warnings (id, tutor_id, complaint_id, issued_by, note) VALUES (?, ?, ?, ?, ?)",
        [uuidv7(), row.against_tutor_id, id, auth.user.sub, cleanNote]
      );
    }

    let autoSuspended = false;
    if (status === "SUSPENDED") {
      await conn.query("UPDATE users SET account_status = 'SUSPENDED' WHERE id = ?", [row.user_id]);
      await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [row.user_id]);
      cacheInvalidatePrefix("search:tutors:");
    } else if (is_verified && status !== "RESOLVED_NO_ACTION") {
      // Check automated verified-complaint suspension threshold (§14.3, excluding dismissed complaints)
      const threshold = await getNumericSetting(conn, "complaint_suspension_threshold", 3);
      const [[cnt]] = await conn.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM complaints
         WHERE against_tutor_id = ? AND is_verified = 1
           AND status <> 'RESOLVED_NO_ACTION' AND deleted_at IS NULL
           AND COALESCE(reviewed_at, created_at) >= DATE_SUB(NOW(3), INTERVAL 90 DAY)`,
        [row.against_tutor_id]
      );
      if (Number(cnt?.cnt ?? 0) >= threshold) {
        await conn.query("UPDATE users SET account_status = 'SUSPENDED' WHERE id = ?", [row.user_id]);
        await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [row.user_id]);
        cacheInvalidatePrefix("search:tutors:");
        autoSuspended = true;
      }
    }

    await conn.commit();

    await writeAuditLog({
      actorId: auth.user.sub,
      action: autoSuspended ? "COMPLAINT_AUTO_SUSPENDED_TUTOR" : `COMPLAINT_${status}`,
      entityType: "complaints",
      entityId: id,
      newValue: { status, is_verified: Boolean(is_verified), auto_suspended: autoSuspended },
      ipAddress: getClientIp(req),
    });

    if (status === "SUSPENDED" || autoSuspended || status === "WARNING_ISSUED") {
      await notifyUserWithRetry(pool, {
        userId: row.user_id,
        mobile: row.mobile,
        email: row.email,
        type: "ALERT",
        title: status === "WARNING_ISSUED" ? "Complaint Warning Issued" : "Account Suspended",
        body:
          status === "WARNING_ISSUED"
            ? `A warning was logged on your tutor record${cleanNote ? `: ${cleanNote}` : ""}.`
            : "Your account was suspended following verified complaints. Main Admin will review.",
      });
    }
    if (autoSuspended) {
      await notifyMainAdmins(
        pool,
        "Auto-Suspension Triggered",
        `Tutor ${row.against_tutor_id} reached the verified complaint threshold and was suspended.`
      );
    }

    return NextResponse.json({ id, status, is_verified: Boolean(is_verified), auto_suspended: autoSuspended });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:COMPLAINT_RESOLVE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to resolve complaint.", 500);
  } finally {
    conn.release();
  }
}
