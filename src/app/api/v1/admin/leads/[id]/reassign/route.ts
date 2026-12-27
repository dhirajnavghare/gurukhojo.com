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

  if (action !== "reassign" && action !== "reopen") {
    return apiError("VALIDATION_ERROR", "action must be reassign or reopen.", 400);
  }
  const cleanReason = typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 500) : null;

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
      if (!canReopenLead(lead.closed_at, student_confirmed === true)) {
        await conn.rollback();
        return apiError(
          "VALIDATION_ERROR",
          "Reopening requires student_confirmed=true and closure within the last 7 days (§12.2).",
          422
        );
      }
      await conn.query(
        "UPDATE lead_assignments SET status = 'TIMEOUT' WHERE lead_id = ? AND status = 'ASSIGNED'",
        [leadId]
      );
      const runtimeReopen = await getRuntimeConfig();
      const reopenExpiryHours = Math.max(1, runtimeReopen.config.business.lead_expiry_hours || 24);
      await conn.query(
        `UPDATE leads
         SET status = 'UNASSIGNED', processing_state = 'PENDING', processing_lock = NULL,
             close_reason = NULL, closed_at = NULL, reopened_at = NOW(3),
             escalated_at = NULL, stale_flagged_at = NULL,
             expiry_at = DATE_ADD(NOW(3), INTERVAL ? HOUR)
         WHERE id = ?`,
        [reopenExpiryHours, leadId]
      );
      await conn.query(
        "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'REOPENED', ?, ?)",
        [uuidv7(), leadId, auth.user.sub, JSON.stringify({ reason: cleanReason })]
      );
      await conn.commit();
      await writeAuditLog({
        actorId: auth.user.sub,
        action: "LEAD_REOPENED",
        entityType: "leads",
        entityId: leadId,
        newValue: { reason: cleanReason },
        ipAddress: getClientIp(req),
      });
      const { matchLead } = await import("@/lib/server/lead-engine");
      const mRes = await matchLead(leadId).catch(() => ({ assigned: false }));
      return NextResponse.json({
        lead_id: leadId,
        status: mRes.assigned ? "ASSIGNED" : "UNASSIGNED",
        reopened: true,
      });
    }

    if (lead.status === "CLOSED" || lead.status === "CONVERTED" || lead.status === "EXPIRED_SLA") {
      await conn.rollback();
      return apiError(
        "CONFLICT",
        `Cannot reassign a lead in ${lead.status} status. Use action="reopen" (within 7 days with student confirmation) or create a new lead.`,
        409
      );
    }

    if (typeof tutor_id !== "string" || !tutor_id.trim()) {
      await conn.rollback();
      return apiError("VALIDATION_ERROR", "tutor_id is required to reassign.", 400);
    }

    const [tRows] = await conn.query<RowDataPacket[]>(
      `SELECT tp.id, tp.user_id, tp.agency_id, tp.direct_access, u.mobile, u.email
       FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id
       WHERE tp.id = ? AND tp.deleted_at IS NULL AND u.deleted_at IS NULL
         AND tp.is_verified = 1 AND u.account_status = 'ACTIVE'
       LIMIT 1`,
      [tutor_id.trim()]
    );
    if (tRows.length === 0) {
      await conn.rollback();
      return apiError("TUTOR_NOT_FOUND", "Target tutor must be ACTIVE and verified.", 404);
    }
    const routeAgency = tRows[0].agency_id && !tRows[0].direct_access ? tRows[0].agency_id : null;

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
      [asgnId, leadId, tutor_id.trim()]
    );
    const runtime = await getRuntimeConfig();
    const expiryHours = Math.max(1, runtime.config.business.lead_expiry_hours || 24);
    const windowMins = runtime.config.business.lead_response_window_minutes || 30;
    await conn.query(
      `UPDATE leads
       SET status = 'ASSIGNED', processing_state = 'ASSIGNED', processing_lock = NULL,
           accepted_by_tutor_id = NULL, assigned_to_agency_id = ?,
           agency_routed_at = IF(? IS NOT NULL, NOW(3), NULL),
           assigned_at = NOW(3), closed_at = NULL, close_reason = NULL,
           stale_flagged_at = NULL, escalated_at = NULL,
           expiry_at = DATE_ADD(NOW(3), INTERVAL ? HOUR)
       WHERE id = ?`,
      [routeAgency, routeAgency, expiryHours, leadId]
    );
    await conn.query(
      "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'REASSIGNED', ?, ?)",
      [uuidv7(), leadId, auth.user.sub, JSON.stringify({ tutor_id: tutor_id.trim(), reason: cleanReason })]
    );
    await conn.commit();

    await writeAuditLog({
      actorId: auth.user.sub,
      action: "LEAD_ADMIN_REASSIGN",
      entityType: "leads",
      entityId: leadId,
      oldValue: { status: lead.status },
      newValue: { tutor_id: tutor_id.trim(), reason: cleanReason },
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
