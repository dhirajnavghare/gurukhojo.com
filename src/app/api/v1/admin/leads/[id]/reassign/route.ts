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
import { getRuntimeConfig } from "@/lib/server/config-service";
import { notifyUserWithRetry } from "@/lib/server/governance";
import { canReopenLead } from "@/lib/server/matching-utils";

/**
 * POST /api/v1/admin/leads/[id]/reassign — Emergency override (§13.5, §18.5.3)
 * Also supports `action: "reopen"` enforcing the 7-day + student confirmation rule (§12.2).
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { id: leadId } = await context.params;
  const { action = "reassign", tutor_id, reason, student_confirmed } = (await req
    .json()
    .catch(() => ({}))) as {
    action?: "reassign" | "reopen";
    tutor_id?: string;
    reason?: string;
    student_confirmed?: boolean;
  };

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ lead_id: leadId, action, status: action === "reopen" ? "UNASSIGNED" : "ASSIGNED" });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [leadRows] = await conn.query<RowDataPacket[]>(
      "SELECT id, status, closed_at FROM leads WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
      [leadId]
    );
    if (leadRows.length === 0) {
      await conn.rollback();
      return apiError("LEAD_NOT_FOUND", "Lead not found.", 404);
    }
    const lead = leadRows[0];

    if (action === "reopen") {
      if (lead.status !== "CLOSED" && lead.status !== "EXPIRED_SLA") {
        await conn.rollback();
        return apiError("VALIDATION_ERROR", "Only CLOSED or EXPIRED_SLA leads can be reopened.", 400);
      }
      if (!canReopenLead(lead.closed_at, Boolean(student_confirmed))) {
        await conn.rollback();
        return apiError(
          "VALIDATION_ERROR",
          "Reopening requires student_confirmed=true and closure within the last 7 days (§12.2).",
          422
        );
      }
      await conn.query(
        "UPDATE leads SET status = 'UNASSIGNED', processing_state = 'PENDING', processing_lock = NULL, close_reason = NULL, closed_at = NULL WHERE id = ?",
        [leadId]
      );
      await conn.query(
        "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'REOPENED', ?, ?)",
        [uuidv7(), leadId, auth.user.sub, JSON.stringify({ reason: reason ?? null })]
      );
      await conn.commit();
      await writeAuditLog({
        actorId: auth.user.sub,
        action: "LEAD_REOPENED",
        entityType: "leads",
        entityId: leadId,
        newValue: { reason: reason ?? null },
        ipAddress: getClientIp(req),
      });
      return NextResponse.json({ lead_id: leadId, status: "UNASSIGNED" });
    }

    if (!tutor_id) {
      await conn.rollback();
      return apiError("VALIDATION_ERROR", "tutor_id is required to reassign.", 400);
    }

    const [tRows] = await conn.query<RowDataPacket[]>(
      "SELECT tp.id, tp.user_id, u.mobile, u.email FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id WHERE tp.id = ? AND tp.deleted_at IS NULL LIMIT 1",
      [tutor_id]
    );
    if (tRows.length === 0) {
      await conn.rollback();
      return apiError("TUTOR_NOT_FOUND", "Target tutor not found.", 404);
    }

    await conn.query(
      "UPDATE lead_assignments SET status = 'TIMEOUT' WHERE lead_id = ? AND status = 'ASSIGNED'",
      [leadId]
    );
    await conn.query(
      "UPDATE lead_assignments SET status = 'REJECTED', rejection_reason = COALESCE(rejection_reason, '[ADMIN_REASSIGNED]') WHERE lead_id = ? AND status = 'ACCEPTED'",
      [leadId]
    );
    const asgnId = uuidv7();
    await conn.query(
      "INSERT INTO lead_assignments (id, lead_id, tutor_id, status, assigned_at) VALUES (?, ?, ?, 'ASSIGNED', NOW(3))",
      [asgnId, leadId, tutor_id]
    );
    const runtime = await getRuntimeConfig();
    const expiryHours = Math.max(1, runtime.config.business.lead_expiry_hours || 24);
    const windowMins = runtime.config.business.lead_response_window_minutes || 30;
    await conn.query(
      `UPDATE leads
       SET status = 'ASSIGNED', processing_state = 'ASSIGNED', processing_lock = NULL,
           accepted_by_tutor_id = NULL, assigned_at = NOW(3),
           expiry_at = COALESCE(expiry_at, DATE_ADD(NOW(3), INTERVAL ? HOUR))
       WHERE id = ?`,
      [expiryHours, leadId]
    );
    await conn.query(
      "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'REASSIGNED', ?, ?)",
      [uuidv7(), leadId, auth.user.sub, JSON.stringify({ tutor_id, reason: reason ?? null })]
    );
    await conn.commit();

    await writeAuditLog({
      actorId: auth.user.sub,
      action: "LEAD_ADMIN_REASSIGN",
      entityType: "leads",
      entityId: leadId,
      oldValue: { status: lead.status },
      newValue: { tutor_id, reason: reason ?? null },
      ipAddress: getClientIp(req),
    });

    await notifyUserWithRetry(pool, {
      userId: tRows[0].user_id,
      mobile: tRows[0].mobile,
      email: tRows[0].email,
      type: "LEAD",
      title: "Lead Reassigned to You",
      body: `An Admin assigned a tuition lead to you. Please respond within ${windowMins} minutes.`,
      payload: { lead_id: leadId, assignment_id: asgnId },
    });

    return NextResponse.json({ lead_id: leadId, assignment_id: asgnId, tutor_id });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:REASSIGN_LEAD_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Lead override action failed.", 500);
  } finally {
    conn.release();
  }
}
