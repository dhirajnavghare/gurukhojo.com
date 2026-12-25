import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { computeCompositeScore } from "@/lib/types";
import { sendEmail, sendSms } from "./integrations";

interface CandidateRow extends RowDataPacket {
  tutor_id: string;
  user_id: string;
  mobile: string;
  email: string | null;
  agency_id: string | null;
  direct_access: number;
  response_rate: string;
  acceptance_rate: string;
  profile_completeness: number;
  response_penalty_active: number;
  last_round_robin_at: Date | null;
  distance_km: number | null;
}

interface RequirementRow extends RowDataPacket {
  id: string;
  subject_id: string;
  level_id: string;
  area_id: string;
  preferred_mode: "ONLINE" | "OFFLINE" | "BOTH" | null;
  preferred_timing: string | null;
  latitude: string;
  longitude: string;
  pincode: string;
  subject_name: string;
  area_name: string;
}

/**
 * 3-Stage Lead Matching Engine (Blueprint §11.3 – §11.5, §17.2 – §17.3)
 *  Stage 1: Hard filters (ACTIVE + AVAILABLE + is_inactive=0 + is_verified=1,
 *           subject+level, pincode, mode, cooldown 3/60m & 20/day, exclude prior)
 *  Stage 2: Composite score ranking (40/30/15/15, 0.5x penalty multiplier)
 *  Stage 3: Top-5 Round-Robin selection (oldest last_round_robin_at first)
 */
export async function matchLead(leadId: string): Promise<{
  assigned: boolean;
  tutorId?: string;
  assignmentId?: string;
  reason?: string;
}> {
  const pool = getMysqlPool();
  if (!pool) return { assigned: false, reason: "MYSQL_NOT_CONFIGURED" };

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [leadRows] = await conn.query<RowDataPacket[]>(
      "SELECT id, requirement_id, status, processing_state FROM leads WHERE id = ? FOR UPDATE",
      [leadId]
    );
    if (leadRows.length === 0) {
      await conn.rollback();
      return { assigned: false, reason: "LEAD_NOT_FOUND" };
    }
    const lead = leadRows[0];
    if (lead.status !== "UNASSIGNED" || lead.processing_state === "ASSIGNED") {
      await conn.rollback();
      return { assigned: false, reason: "ALREADY_PROCESSED" };
    }

    await conn.query("UPDATE leads SET processing_state = 'MATCHING' WHERE id = ?", [leadId]);

    const [reqRows] = await conn.query<RequirementRow[]>(
      `SELECT sr.id, sr.subject_id, sr.level_id, sr.area_id, sr.preferred_mode, sr.preferred_timing,
              a.latitude, a.longitude, a.pincode, a.name AS area_name, s.name AS subject_name
       FROM student_requirements sr
       JOIN areas a ON a.id = sr.area_id
       JOIN subjects s ON s.id = sr.subject_id
       WHERE sr.id = ? LIMIT 1`,
      [lead.requirement_id]
    );
    if (reqRows.length === 0) {
      await conn.rollback();
      return { assigned: false, reason: "REQUIREMENT_NOT_FOUND" };
    }
    const req = reqRows[0];
    const refLat = Number(req.latitude);
    const refLng = Number(req.longitude);

    const [candidates] = await conn.query<CandidateRow[]>(
      `SELECT
         mt.tutor_id, mt.user_id, u.mobile, u.email, mt.agency_id, mt.direct_access,
         mt.response_rate, mt.acceptance_rate, mt.profile_completeness,
         mt.response_penalty_active, mt.last_round_robin_at,
         (6371 * ACOS(
           LEAST(1, GREATEST(-1,
             COS(RADIANS(?)) * COS(RADIANS(a.latitude)) *
             COS(RADIANS(a.longitude) - RADIANS(?)) +
             SIN(RADIANS(?)) * SIN(RADIANS(a.latitude))
           ))
         )) AS distance_km
       FROM v_matchable_tutors mt
       JOIN users u ON u.id = mt.user_id
       JOIN tutor_subjects ts ON ts.tutor_id = mt.tutor_id
       JOIN tutor_service_areas tsa ON tsa.tutor_id = mt.tutor_id
       JOIN areas a ON a.id = tsa.area_id
       WHERE ts.subject_id = ?
         AND ts.level_id = ?
         AND tsa.pincode = ?
         AND (? IS NULL OR ? = 'BOTH' OR mt.teaching_mode = 'BOTH' OR mt.teaching_mode = ?)
         AND NOT (mt.lead_count_window >= 3 AND EXISTS (
           SELECT 1 FROM tutor_profiles tp2
           WHERE tp2.id = mt.tutor_id AND tp2.lead_window_reset_at > NOW(3)
         ))
         AND NOT (mt.lead_count_today >= 20 AND EXISTS (
           SELECT 1 FROM tutor_profiles tp3
           WHERE tp3.id = mt.tutor_id AND tp3.lead_day_date = CURDATE()
         ))
         AND NOT EXISTS (
           SELECT 1 FROM lead_assignments la
           WHERE la.lead_id = ? AND la.tutor_id = mt.tutor_id
         )
       GROUP BY mt.tutor_id, mt.user_id, u.mobile, u.email, mt.agency_id, mt.direct_access,
                mt.response_rate, mt.acceptance_rate, mt.profile_completeness,
                mt.response_penalty_active, mt.last_round_robin_at, a.latitude, a.longitude`,
      [
        refLat, refLng, refLat,
        req.subject_id, req.level_id, req.pincode,
        req.preferred_mode, req.preferred_mode, req.preferred_mode,
        leadId,
      ]
    );

    if (candidates.length === 0) {
      await conn.query("UPDATE leads SET processing_state = 'PENDING' WHERE id = ?", [leadId]);
      await conn.commit();
      return { assigned: false, reason: "NO_ELIGIBLE_TUTORS" };
    }

    // Stage 2: Deduplicate by tutor_id (keep nearest service area), then composite rank & take Top-5
    const byTutor = new Map<string, CandidateRow & { score: number }>();
    for (const c of candidates) {
      const score = computeCompositeScore(
        Number(c.response_rate),
        Number(c.acceptance_rate),
        Number(c.profile_completeness),
        c.distance_km !== null ? Number(c.distance_km) : null,
        Boolean(c.response_penalty_active)
      );
      const existing = byTutor.get(c.tutor_id);
      if (!existing || score > existing.score) {
        byTutor.set(c.tutor_id, { ...c, score });
      }
    }

    const scored = Array.from(byTutor.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 5); // Stage 3: Top-5 distinct tutors pool

    // Round-Robin: pick tutor with oldest last_round_robin_at (NULL first)
    scored.sort((a, b) => {
      const ta = a.last_round_robin_at ? new Date(a.last_round_robin_at).getTime() : 0;
      const tb = b.last_round_robin_at ? new Date(b.last_round_robin_at).getTime() : 0;
      return ta - tb;
    });
    const chosen = scored[0];

    const assignmentId = uuidv7();
    await conn.query(
      `INSERT INTO lead_assignments (id, lead_id, tutor_id, status, assigned_at)
       VALUES (?, ?, ?, 'ASSIGNED', NOW(3))`,
      [assignmentId, leadId, chosen.tutor_id]
    );

    const routeAgency = chosen.agency_id && !chosen.direct_access ? chosen.agency_id : null;
    await conn.query(
      `UPDATE leads
       SET status = 'ASSIGNED', processing_state = 'ASSIGNED',
           assigned_to_agency_id = ?,
           agency_routed_at = IF(? IS NOT NULL, NOW(3), agency_routed_at)
       WHERE id = ?`,
      [routeAgency, routeAgency, leadId]
    );

    await conn.query(
      `UPDATE tutor_profiles
       SET last_round_robin_at = NOW(3),
           last_lead_assigned_at = NOW(3),
           lead_count_window = IF(lead_window_reset_at IS NULL OR lead_window_reset_at <= NOW(3), 1, lead_count_window + 1),
           lead_window_reset_at = IF(lead_window_reset_at IS NULL OR lead_window_reset_at <= NOW(3), DATE_ADD(NOW(3), INTERVAL 60 MINUTE), lead_window_reset_at),
           lead_count_today = IF(lead_day_date = CURDATE(), lead_count_today + 1, 1),
           lead_day_date = CURDATE()
       WHERE id = ?`,
      [chosen.tutor_id]
    );

    await conn.query(
      `INSERT INTO lead_events (id, lead_id, event_type, payload)
       VALUES (?, ?, 'ASSIGNED', ?)`,
      [uuidv7(), leadId, JSON.stringify({ tutor_id: chosen.tutor_id, assignment_id: assignmentId, score: chosen.score })]
    );

    await conn.commit();

    // Fire-and-forget optional notifications (MSG91 SMS + Hostinger SMTP Email when configured)
    await sendSms({
      mobile: chosen.mobile,
      message: `New GuruKhojo lead for ${req.subject_name} in ${req.area_name}. Respond within 30 minutes.`,
    });
    if (chosen.email) {
      await sendEmail({
        to: chosen.email,
        subject: `New Lead: ${req.subject_name} in ${req.area_name}`,
        text: `You have a new GuruKhojo tuition lead for ${req.subject_name} in ${req.area_name}. Please respond within 30 minutes in your tutor dashboard.`,
      });
    }

    return { assigned: true, tutorId: chosen.tutor_id, assignmentId };
  } catch (err) {
    await conn.rollback();
    await markFailed(conn, leadId);
    throw err;
  } finally {
    conn.release();
  }
}

async function markFailed(conn: PoolConnection, leadId: string) {
  try {
    await conn.query("UPDATE leads SET processing_state = 'FAILED' WHERE id = ?", [leadId]);
  } catch {
    // ignore
  }
}

/** Atomic accept_lead() — single conditional UPDATE guarantees exactly one winner (§11.4). */
export async function acceptLeadAtomic(
  assignmentId: string,
  tutorUserId: string
): Promise<{
  ok: boolean;
  code?: string;
  message?: string;
  contact?: { name: string; mobile: string };
}> {
  const pool = getMysqlPool();
  if (!pool) return { ok: false, code: "MYSQL_NOT_CONFIGURED", message: "MySQL not configured" };

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT la.id, la.lead_id, la.tutor_id, la.status, la.assigned_at,
              sr.contact_name, sr.contact_mobile, tp.user_id
       FROM lead_assignments la
       JOIN leads l ON l.id = la.lead_id
       JOIN student_requirements sr ON sr.id = l.requirement_id
       JOIN tutor_profiles tp ON tp.id = la.tutor_id
       WHERE la.id = ? FOR UPDATE`,
      [assignmentId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return { ok: false, code: "LEAD_NOT_FOUND", message: "Assignment not found" };
    }
    const row = rows[0];
    if (row.user_id !== tutorUserId) {
      await conn.rollback();
      return { ok: false, code: "FORBIDDEN", message: "Not your assignment" };
    }
    if (row.status !== "ASSIGNED") {
      await conn.rollback();
      return { ok: false, code: "LEAD_ALREADY_ACCEPTED", message: "Assignment is no longer open" };
    }

    const [upd] = await conn.query<import("mysql2/promise").ResultSetHeader>(
      `UPDATE lead_assignments
       SET status = 'ACCEPTED', accepted_at = NOW(3), responded_at = NOW(3)
       WHERE id = ? AND status = 'ASSIGNED'`,
      [assignmentId]
    );
    if (upd.affectedRows !== 1) {
      await conn.rollback();
      return { ok: false, code: "LEAD_ALREADY_ACCEPTED", message: "Lead already claimed" };
    }

    await conn.query(
      "UPDATE leads SET status = 'ACCEPTED', accepted_by_tutor_id = ? WHERE id = ?",
      [row.tutor_id, row.lead_id]
    );
    await conn.query(
      `UPDATE tutor_profiles
       SET availability_status = 'BUSY', busy_since = NOW(3), consecutive_ignores = 0
       WHERE id = ?`,
      [row.tutor_id]
    );
    await conn.query(
      "INSERT INTO lead_events (id, lead_id, event_type, actor_id) VALUES (?, ?, 'ACCEPTED', ?)",
      [uuidv7(), row.lead_id, tutorUserId]
    );

    await conn.commit();
    return {
      ok: true,
      contact: { name: row.contact_name, mobile: row.contact_mobile },
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function rejectLeadAndRotate(
  assignmentId: string,
  tutorUserId: string,
  reason?: string
): Promise<{ ok: boolean; code?: string; reassignedTo?: string | null }> {
  const pool = getMysqlPool();
  if (!pool) return { ok: false, code: "MYSQL_NOT_CONFIGURED" };

  const conn = await pool.getConnection();
  let leadId = "";
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT la.id, la.lead_id, la.tutor_id, la.status, tp.user_id
       FROM lead_assignments la
       JOIN tutor_profiles tp ON tp.id = la.tutor_id
       WHERE la.id = ? FOR UPDATE`,
      [assignmentId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return { ok: false, code: "LEAD_NOT_FOUND" };
    }
    const row = rows[0];
    if (row.user_id !== tutorUserId) {
      await conn.rollback();
      return { ok: false, code: "FORBIDDEN" };
    }
    if (row.status !== "ASSIGNED") {
      await conn.rollback();
      return { ok: false, code: "LEAD_ALREADY_CLOSED" };
    }
    leadId = row.lead_id;

    await conn.query(
      `UPDATE lead_assignments
       SET status = 'REJECTED', responded_at = NOW(3), rejection_reason = ?
       WHERE id = ?`,
      [reason ?? null, assignmentId]
    );
    await conn.query(
      "UPDATE leads SET status = 'UNASSIGNED', processing_state = 'PENDING' WHERE id = ?",
      [leadId]
    );
    await conn.query(
      "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'REJECTED', ?, ?)",
      [uuidv7(), leadId, tutorUserId, JSON.stringify({ reason: reason ?? null })]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  const next = await matchLead(leadId);
  return { ok: true, reassignedTo: next.tutorId ?? null };
}
