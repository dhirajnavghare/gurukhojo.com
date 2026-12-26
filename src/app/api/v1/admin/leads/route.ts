import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getAgencyScopeId,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  requireStaffPermission,
  writeAuditLog,
} from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { notifyUserWithRetry } from "@/lib/server/governance";
import { buildCursorEnvelope, parsePagination } from "@/lib/server/pagination";

export async function GET(req: NextRequest) {
  const auth = await requireStaffPermission(req, "STUDENT_LEADS");
  if ("error" in auth) return auth.error;
  const status = req.nextUrl.searchParams.get("status");
  const { limit, cursor } = parsePagination(req.nextUrl.searchParams);
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ leads: [], data: [], next_cursor: null, total_count: 0 });
  }

  const params: Array<string | number> = [];
  const where = ["l.deleted_at IS NULL"];
  const countWhere = ["deleted_at IS NULL"];
  const countParams: string[] = [];

  if (auth.user.role === "STAFF") {
    const agencyId = await getAgencyScopeId(pool, auth.user.sub);
    if (agencyId) {
      where.push("l.assigned_to_agency_id = ?");
      params.push(agencyId);
      countWhere.push("assigned_to_agency_id = ?");
      countParams.push(agencyId);
    }
  }
  if (status && status !== "ALL") {
    where.push("l.status = ?");
    params.push(status);
    countWhere.push("status = ?");
    countParams.push(status);
  }
  if (cursor) {
    where.push("l.id < ?");
    params.push(cursor);
  }

  const [rows] = await pool.query<Array<RowDataPacket & { id: string }>>(
    `SELECT l.id, l.status, l.processing_state, l.stale_flagged_at, l.admin_notes, l.created_at,
            s.name AS subject_name, lv.name AS level_name, a.name AS area_name,
            sr.preferred_mode, sr.budget_min, sr.budget_max,
            u.full_name AS assigned_tutor_name, ap.agency_name
     FROM leads l
     JOIN student_requirements sr ON sr.id = l.requirement_id
     JOIN subjects s ON s.id = sr.subject_id
     JOIN levels lv ON lv.id = sr.level_id
     JOIN areas a ON a.id = sr.area_id
     LEFT JOIN tutor_profiles tp ON tp.id = l.accepted_by_tutor_id
     LEFT JOIN users u ON u.id = tp.user_id
     LEFT JOIN agency_profiles ap ON ap.id = l.assigned_to_agency_id
     WHERE ${where.join(" AND ")}
     ORDER BY l.id DESC LIMIT ?`,
    [...params, limit + 1]
  );
  const [[cnt]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM leads WHERE ${countWhere.join(" AND ")}`,
    countParams
  );
  const envelope = buildCursorEnvelope(rows, limit, Number(cnt?.cnt ?? 0));
  return NextResponse.json({ ...envelope, leads: envelope.data });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { lead_id, tutor_id, reason } = (await req.json().catch(() => ({}))) as {
    lead_id?: string;
    tutor_id?: string;
    reason?: string;
  };
  if (!lead_id || !tutor_id) {
    return apiError("VALIDATION_ERROR", "lead_id and tutor_id required.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ lead_id, tutor_id, reassigned: true });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [leadRows] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM leads WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
      [lead_id]
    );
    if (leadRows.length === 0) {
      await conn.rollback();
      return apiError("LEAD_NOT_FOUND", "Lead not found.", 404);
    }
    const [tutorRows] = await conn.query<RowDataPacket[]>(
      "SELECT tp.id, tp.user_id, u.mobile, u.email FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id WHERE tp.id = ? AND tp.deleted_at IS NULL LIMIT 1",
      [tutor_id]
    );
    if (tutorRows.length === 0) {
      await conn.rollback();
      return apiError("TUTOR_NOT_FOUND", "Target tutor not found.", 404);
    }
    await conn.query("UPDATE lead_assignments SET status = 'TIMEOUT' WHERE lead_id = ? AND status = 'ASSIGNED'", [lead_id]);
    const asgnId = uuidv7();
    await conn.query(
      "INSERT INTO lead_assignments (id, lead_id, tutor_id, status) VALUES (?, ?, ?, 'ASSIGNED')",
      [asgnId, lead_id, tutor_id]
    );
    await conn.query("UPDATE leads SET status = 'ASSIGNED', processing_state = 'ASSIGNED' WHERE id = ?", [lead_id]);
    await conn.query(
      "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'REASSIGNED', ?, ?)",
      [uuidv7(), lead_id, auth.user.sub, JSON.stringify({ tutor_id, reason: reason ?? null })]
    );
    await conn.commit();
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "LEAD_ADMIN_REASSIGN",
      entityType: "leads",
      entityId: lead_id,
      newValue: { tutor_id, reason: reason ?? null },
      ipAddress: getClientIp(req),
    });
    const runtime = await getRuntimeConfig();
    const windowMins = runtime.config.business.lead_response_window_minutes || 30;
    await notifyUserWithRetry(pool, {
      userId: tutorRows[0].user_id,
      mobile: tutorRows[0].mobile,
      email: tutorRows[0].email,
      type: "LEAD",
      title: "Lead Reassigned to You",
      body: `An Admin assigned a tuition lead to you. Please respond within ${windowMins} minutes.`,
      payload: { lead_id, assignment_id: asgnId },
    });
    return NextResponse.json({ lead_id, assignment_id: asgnId, tutor_id });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:LEAD_REASSIGN_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Lead reassignment failed.", 500);
  } finally {
    conn.release();
  }
}
