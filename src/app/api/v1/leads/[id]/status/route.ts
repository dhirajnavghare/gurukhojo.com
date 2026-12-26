import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, getClientIp, isSameOriginRequest, requireAuth, writeAuditLog } from "@/lib/server/auth";
import { notifyMainAdmins } from "@/lib/server/governance";
import { isValidLeadTransition } from "@/lib/server/matching-utils";
import type { LeadStatus } from "@/lib/types";

const ALLOWED = new Set(["DEMO_SCHEDULED", "CONVERTED", "CLOSED"]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["TUTOR", "MAIN_ADMIN", "AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const { status, close_reason } = (await req.json().catch(() => ({}))) as {
    status?: string;
    close_reason?: string;
  };
  if (!status || !ALLOWED.has(status)) {
    return apiError("VALIDATION_ERROR", "Allowed status: DEMO_SCHEDULED, CONVERTED, CLOSED", 400);
  }
  if (close_reason !== undefined && (typeof close_reason !== "string" || close_reason.length > 500)) {
    return apiError("VALIDATION_ERROR", "close_reason must be a string up to 500 characters.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.status, tp.user_id AS tutor_user_id, ap.user_id AS agency_user_id
     FROM leads l
     LEFT JOIN tutor_profiles tp ON tp.id = l.accepted_by_tutor_id
     LEFT JOIN agency_profiles ap ON ap.id = l.assigned_to_agency_id
     WHERE l.id = ? AND l.deleted_at IS NULL LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("LEAD_NOT_FOUND", "Lead not found.", 404);

  const isAdmin = auth.user.role === "MAIN_ADMIN";
  const isAllowed =
    isAdmin ||
    (auth.user.role === "TUTOR" && rows[0].tutor_user_id === auth.user.sub) ||
    (auth.user.role === "AGENCY_ADMIN" && rows[0].agency_user_id === auth.user.sub);

  if (!isAllowed) {
    return apiError("FORBIDDEN", "You do not own this lead.", 403);
  }
  if (!isValidLeadTransition(rows[0].status as LeadStatus, status as LeadStatus, isAdmin)) {
    return apiError(
      "CONFLICT",
      `Invalid lead status transition from ${rows[0].status} to ${status}.`,
      409
    );
  }

  const [updRes] = await pool.query<ResultSetHeader>(
    `UPDATE leads
     SET status = ?,
         close_reason = ?,
         converted_at = IF(? = 'CONVERTED', NOW(3), converted_at),
         closed_at = IF(? = 'CLOSED', NOW(3), closed_at)
     WHERE id = ? AND status = ?`,
    [status, close_reason ?? null, status, status, id, rows[0].status]
  );
  if (updRes.affectedRows !== 1) {
    return apiError("CONFLICT", "Lead status changed concurrently. Please refresh and try again.", 409);
  }
  if (status === "CLOSED") {
    await pool.query(
      "UPDATE lead_assignments SET status = 'TIMEOUT' WHERE lead_id = ? AND status = 'ASSIGNED'",
      [id]
    );
  }
  await pool.query(
    "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, ?, ?, ?)",
    [uuidv7(), id, status, auth.user.sub, JSON.stringify({ from: rows[0].status, close_reason: close_reason ?? null })]
  );
  await writeAuditLog({
    actorId: auth.user.sub,
    action: `LEAD_STATUS_${status}`,
    entityType: "leads",
    entityId: id,
    oldValue: { status: rows[0].status },
    newValue: { status, close_reason: close_reason ?? null },
    ipAddress: getClientIp(req),
  });

  // Blueprint §12: Notify Main Admin if accepted tutor closes a lead
  if (status === "CLOSED" && auth.user.role === "TUTOR") {
    await notifyMainAdmins(
      pool,
      "Accepted Lead Closed by Tutor",
      `Lead ${id} was marked CLOSED${close_reason ? ` (${close_reason})` : ""}.`,
      { lead_id: id }
    );
  }
  return NextResponse.json({ id, status });
}
