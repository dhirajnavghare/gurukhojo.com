import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { computeCompositeScore } from "@/lib/types";
import { cacheInvalidatePrefix } from "./cache";
import { writeAuditLog } from "./auth";
import { getNumericSetting, notifyMainAdmins, notifyUserWithRetry } from "./governance";
import { getRuntimeConfig } from "./config-service";
import {
  applyExplorationSlot,
  parsePreferredTiming,
} from "./matching-utils";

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
 * 3-Stage Lead Matching Engine (Blueprint v30 §11.3–§11.5, §17.2–§17.4, §18.2–§18.3)
 *  - Atomic idempotency claim via processing_state='PENDING' + processing_lock UUID
 *  - Stage 1: Hard filters (v_matchable_tutors, exact subject+level, 5 km great-circle radius,
 *             teaching mode, cooldowns 3/60m & 20/day, exclude prior, granular tutor_busy_slots)
 *  - Stage 2: Composite score ranking (40/30/15/15, 0.5x penalty) + new-tutor exploration slot
 *  - Stage 3: Top-5 Round-Robin selection (oldest last_round_robin_at first)
 */
export async function matchLead(leadId: string): Promise<{
  assigned: boolean;
  tutorId?: string;
  assignmentId?: string;
  reason?: string;
}> {
  const pool = getMysqlPool();
  if (!pool) return { assigned: false, reason: "MYSQL_NOT_CONFIGURED" };

  const lockId = uuidv7();
  const conn = await pool.getConnection();
  try {
    // Atomic idempotency claim (§18.3) — avoids duplicate concurrent matching
    const [claim] = await conn.query<ResultSetHeader>(
      `UPDATE leads
       SET processing_state = 'MATCHING', processing_lock = ?
       WHERE id = ? AND status = 'UNASSIGNED' AND processing_state = 'PENDING'
         AND (admin_notes IS NULL OR admin_notes NOT LIKE '%[ABUSE_FLAGGED:%')`,
      [lockId, leadId]
    );
    if (claim.affectedRows !== 1) {
      return { assigned: false, reason: "ALREADY_PROCESSED" };
    }

    await conn.beginTransaction();

    const [leadRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, requirement_id, expiry_at,
              IF(expiry_at IS NOT NULL AND expiry_at <= NOW(3), 1, 0) AS is_expired,
              IF(DATE_ADD(COALESCE(reopened_at, created_at), INTERVAL 90 MINUTE) <= NOW(3), 1, 0) AS is_sla_expired
       FROM leads WHERE id = ? AND processing_lock = ? AND status = 'UNASSIGNED' FOR UPDATE`,
      [leadId, lockId]
    );
    if (leadRows.length === 0) {
      await conn.rollback();
      await conn.query(
        "UPDATE leads SET processing_state = 'PENDING', processing_lock = NULL WHERE id = ? AND processing_lock = ?",
        [leadId, lockId]
      ).catch(() => {});
      return { assigned: false, reason: "LOCK_LOST" };
    }
    const lead = leadRows[0];
    if (Number(lead.is_expired) === 1 || Number(lead.is_sla_expired) === 1) {
      await conn.query(
        "UPDATE leads SET processing_state = 'PENDING', processing_lock = NULL WHERE id = ? AND status = 'UNASSIGNED'",
        [leadId]
      );
      await conn.commit();
      return { assigned: false, reason: Number(lead.is_sla_expired) === 1 ? "LEAD_SLA_EXPIRED" : "LEAD_EXPIRED" };
    }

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
      await conn.query(
        "UPDATE leads SET processing_state = 'PENDING', processing_lock = NULL WHERE id = ?",
        [leadId]
      );
      await conn.commit();
      return { assigned: false, reason: "REQUIREMENT_NOT_FOUND" };
    }
    const req = reqRows[0];
    const refLat = Number(req.latitude);
    const refLng = Number(req.longitude);
    const radiusKm = await getNumericSetting(conn, "match_radius_km", 5);
    const expiryHours = Math.max(1, await getNumericSetting(conn, "lead_expiry_hours", 24));
    const hourlyCooldownMax = Math.max(1, await getNumericSetting(conn, "tutor_cooldown_hourly_max", 3));
    const dailyCooldownMax = Math.max(1, await getNumericSetting(conn, "tutor_cooldown_daily_max", 20));
    // §17.4: Push granular tutor_busy_slots check directly into Stage 1 SQL via NOT EXISTS
    // (backed by idx_tbs_tutor_day composite index). Skipped entirely when no timing is specified.
    const prefWindow = parsePreferredTiming(req.preferred_timing);
    const busyParams: Array<string | number> = [];
    let busySlotClause = "";
    if (prefWindow) {
      if (prefWindow.dayOfWeek !== null) {
        busySlotClause = `AND NOT EXISTS (
           SELECT 1 FROM tutor_busy_slots tbs
           WHERE tbs.tutor_id = mt.tutor_id
             AND (tbs.day_of_week IS NULL OR tbs.day_of_week = ?)
             AND tbs.slot_start < ?
             AND tbs.slot_end > ?
         )`;
        busyParams.push(prefWindow.dayOfWeek, prefWindow.end, prefWindow.start);
      } else {
        busySlotClause = `AND NOT EXISTS (
           SELECT 1 FROM tutor_busy_slots tbs
           WHERE tbs.tutor_id = mt.tutor_id
             AND tbs.slot_start < ?
             AND tbs.slot_end > ?
         )`;
        busyParams.push(prefWindow.end, prefWindow.start);
      }
    }

    const [candidates] = await conn.query<CandidateRow[]>(
      `SELECT
         mt.tutor_id, mt.user_id, u.mobile, u.email, mt.agency_id, mt.direct_access,
         mt.response_rate, mt.acceptance_rate, mt.profile_completeness,
         mt.response_penalty_active, mt.last_round_robin_at,
         MIN(6371 * ACOS(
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
         AND a.is_active = 1
         AND (? IS NULL OR ? = 'BOTH' OR mt.teaching_mode = 'BOTH' OR mt.teaching_mode = ?)
         AND NOT (mt.lead_count_window >= ? AND EXISTS (
           SELECT 1 FROM tutor_profiles tp2
           WHERE tp2.id = mt.tutor_id AND tp2.lead_window_reset_at > NOW(3)
         ))
         AND NOT (mt.lead_count_today >= ? AND EXISTS (
           SELECT 1 FROM tutor_profiles tp3
           WHERE tp3.id = mt.tutor_id AND tp3.lead_day_date = DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE))
         ))
         AND NOT EXISTS (
           SELECT 1 FROM lead_assignments la
           WHERE la.lead_id = ? AND la.tutor_id = mt.tutor_id
         )
         ${busySlotClause}
       GROUP BY mt.tutor_id, mt.user_id, u.mobile, u.email, mt.agency_id, mt.direct_access,
                mt.response_rate, mt.acceptance_rate, mt.profile_completeness,
                mt.response_penalty_active, mt.last_round_robin_at
       HAVING distance_km <= ?
       ORDER BY (
         (mt.response_rate * 0.40 + mt.acceptance_rate * 0.30 + mt.profile_completeness * 0.15 + (1 / (1 + GREATEST(0, COALESCE(distance_km, 0)))) * 100 * 0.15)
         * IF(mt.response_penalty_active = 1, 0.5, 1.0)
       ) DESC, distance_km ASC
       LIMIT 50`,
      [
        refLat, refLng, refLat,
        req.subject_id, req.level_id,
        req.preferred_mode, req.preferred_mode, req.preferred_mode,
        hourlyCooldownMax, dailyCooldownMax,
        leadId,
        ...busyParams,
        radiusKm,
      ]
    );

    if (candidates.length === 0) {
      await conn.query(
        "UPDATE leads SET processing_state = 'PENDING', processing_lock = NULL WHERE id = ?",
        [leadId]
      );
      await conn.commit();
      await notifyMainAdmins(
        pool,
        "Unmatched Lead Needs Review",
        `No eligible tutors within ${radiusKm} km for ${req.subject_name} in ${req.area_name}.`,
        { lead_id: leadId }
      );
      return { assigned: false, reason: "NO_ELIGIBLE_TUTORS" };
    }

    // Stage 2: Deduplicate by tutor_id (keep nearest/highest score)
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

    const stage1Ranked = Array.from(byTutor.values()).sort((a, b) => b.score - a.score);
    let top5 = stage1Ranked.slice(0, 5);

    // New-tutor exploration rule (§11.3, §18.2)
    if (top5.length === 5 && stage1Ranked.length > 5) {
      const allIds = stage1Ranked.map((t) => t.tutor_id);
      const [cntRows] = await conn.query<RowDataPacket[]>(
        "SELECT tutor_id, COUNT(*) AS cnt FROM lead_assignments WHERE tutor_id IN (?) GROUP BY tutor_id",
        [allIds]
      );
      const counts = new Map<string, number>();
      for (const r of cntRows) counts.set(r.tutor_id, Number(r.cnt));
      top5 = applyExplorationSlot(top5, stage1Ranked, counts);
    }

    // Stage 3: Round-Robin within Top-5 pool (oldest last_round_robin_at first)
    top5.sort((a, b) => {
      const ta = a.last_round_robin_at ? new Date(a.last_round_robin_at).getTime() : 0;
      const tb = b.last_round_robin_at ? new Date(b.last_round_robin_at).getTime() : 0;
      return ta - tb;
    });
    const chosen = top5[0];

    const assignmentId = uuidv7();
    await conn.query(
      `INSERT INTO lead_assignments (id, lead_id, tutor_id, status, assigned_at)
       VALUES (?, ?, ?, 'ASSIGNED', NOW(3))`,
      [assignmentId, leadId, chosen.tutor_id]
    );

    const routeAgency = chosen.agency_id && !chosen.direct_access ? chosen.agency_id : null;
    const [leadAssignUpd] = await conn.query<ResultSetHeader>(
      `UPDATE leads
       SET status = 'ASSIGNED',
           processing_state = 'ASSIGNED',
           processing_lock = NULL,
           assigned_at = COALESCE(assigned_at, NOW(3)),
           expiry_at = COALESCE(expiry_at, DATE_ADD(NOW(3), INTERVAL ? HOUR)),
           assigned_to_agency_id = ?,
           agency_routed_at = IF(? IS NOT NULL, NOW(3), agency_routed_at)
       WHERE id = ? AND status = 'UNASSIGNED' AND processing_lock = ?`,
      [expiryHours, routeAgency, routeAgency, leadId, lockId]
    );
    if (leadAssignUpd.affectedRows !== 1) {
      await conn.rollback();
      return { assigned: false, reason: "LEAD_STATUS_CHANGED" };
    }

    await conn.query(
      `UPDATE tutor_profiles
       SET last_round_robin_at = NOW(3),
           last_lead_assigned_at = NOW(3),
           lead_count_window = IF(lead_window_reset_at IS NULL OR lead_window_reset_at <= NOW(3), 1, lead_count_window + 1),
           lead_window_reset_at = IF(lead_window_reset_at IS NULL OR lead_window_reset_at <= NOW(3), DATE_ADD(NOW(3), INTERVAL 60 MINUTE), lead_window_reset_at),
           lead_count_today = IF(lead_day_date = DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE)), lead_count_today + 1, 1),
           lead_day_date = DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE))
       WHERE id = ?`,
      [chosen.tutor_id]
    );

    await conn.query(
      "INSERT INTO lead_events (id, lead_id, event_type, payload) VALUES (?, ?, 'ASSIGNED', ?)",
      [uuidv7(), leadId, JSON.stringify({ tutor_id: chosen.tutor_id, assignment_id: assignmentId, score: chosen.score })]
    );

    await conn.commit();

    await writeAuditLog({
      actorId: null,
      action: "LEAD_ASSIGNED",
      entityType: "leads",
      entityId: leadId,
      newValue: { tutor_id: chosen.tutor_id, assignment_id: assignmentId, score: chosen.score, route_agency_id: routeAgency },
    });

    // Notify chosen tutor (+ agency admin if routed through agency)
    const responseWindowMins = await getNumericSetting(pool, "lead_response_window_minutes", 30);
    await notifyUserWithRetry(pool, {
      userId: chosen.user_id,
      mobile: chosen.mobile,
      email: chosen.email,
      type: "LEAD",
      title: `New Lead: ${req.subject_name} in ${req.area_name}`,
      body: `New GuruKhojo lead for ${req.subject_name} in ${req.area_name}. Respond within ${responseWindowMins} minutes.`,
      payload: { lead_id: leadId, assignment_id: assignmentId },
    });

    if (routeAgency) {
      const [agRows] = await pool.query<RowDataPacket[]>(
        `SELECT ap.user_id, u.mobile, u.email
         FROM agency_profiles ap
         JOIN users u ON u.id = ap.user_id
         WHERE ap.id = ? LIMIT 1`,
        [routeAgency]
      );
      if (agRows.length > 0) {
        await notifyUserWithRetry(pool, {
          userId: agRows[0].user_id,
          mobile: agRows[0].mobile,
          email: agRows[0].email,
          type: "LEAD",
          title: "New Agency Lead Routed",
          body: `Lead for ${req.subject_name} in ${req.area_name} was routed to an affiliated tutor.`,
          payload: { lead_id: leadId },
        });
      }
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
    await conn.query(
      "UPDATE leads SET processing_state = 'FAILED', processing_lock = NULL WHERE id = ?",
      [leadId]
    );
  } catch {
    // ignore
  }
}

/**
 * Atomic accept_lead() — checks ownership, ASSIGNED status, and 30-min response window (§11.4.2).
 */
export async function acceptLeadAtomic(
  assignmentId: string,
  tutorUserId: string
): Promise<{
  ok: boolean;
  code?: string;
  message?: string;
  contact?: { name: string; mobile: string; email?: string | null; visibility_masked?: boolean };
}> {
  const pool = getMysqlPool();
  if (!pool) return { ok: false, code: "MYSQL_NOT_CONFIGURED", message: "MySQL not configured" };

  const runtimeCfg = await getRuntimeConfig();
  const windowMinutes = Math.max(5, runtimeCfg.config.business.lead_response_window_minutes || 30);
  const contactVisible = runtimeCfg.capabilities.features.tutor_contact_visibility.effective;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT la.id, la.lead_id, la.tutor_id, la.status, la.assigned_at, l.status AS lead_status,
              IF(TIMESTAMPDIFF(SECOND, la.assigned_at, NOW(3)) > ?, 1, 0) AS is_expired,
              sr.contact_name, sr.contact_mobile, sr.contact_email, tp.user_id
       FROM lead_assignments la
       JOIN leads l ON l.id = la.lead_id
       JOIN student_requirements sr ON sr.id = l.requirement_id
       JOIN tutor_profiles tp ON tp.id = la.tutor_id
       WHERE la.id = ? FOR UPDATE`,
      [windowMinutes * 60, assignmentId]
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
    if (row.status !== "ASSIGNED" || row.lead_status !== "ASSIGNED") {
      await conn.rollback();
      return { ok: false, code: "LEAD_ALREADY_ACCEPTED", message: "Assignment or lead is no longer open" };
    }
    if (Number(row.is_expired) === 1) {
      await conn.rollback();
      return {
        ok: false,
        code: "LEAD_ASSIGNMENT_EXPIRED",
        message: `The ${windowMinutes}-minute response window for this assignment has expired.`,
      };
    }

    const [leadUpd] = await conn.query<ResultSetHeader>(
      "UPDATE leads SET status = 'ACCEPTED', accepted_by_tutor_id = ?, accepted_at = NOW(3) WHERE id = ? AND status = 'ASSIGNED'",
      [row.tutor_id, row.lead_id]
    );
    if (leadUpd.affectedRows !== 1) {
      await conn.rollback();
      return { ok: false, code: "LEAD_ALREADY_ACCEPTED", message: "Lead is no longer open for acceptance" };
    }

    const [upd] = await conn.query<ResultSetHeader>(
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
    cacheInvalidatePrefix("search:tutors:");
    await writeAuditLog({
      actorId: tutorUserId,
      action: "LEAD_STATUS_ACCEPTED",
      entityType: "leads",
      entityId: String(row.lead_id),
      oldValue: { status: "ASSIGNED" },
      newValue: { status: "ACCEPTED", assignment_id: assignmentId },
    });
    return {
      ok: true,
      contact: contactVisible
        ? {
            name: row.contact_name,
            mobile: row.contact_mobile || "",
            email: row.contact_email || null,
          }
        : {
            name: row.contact_name,
            mobile: "",
            email: null,
            visibility_masked: true,
          },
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
  let isSlaExpired = false;
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT la.id, la.lead_id, la.tutor_id, la.status, l.status AS lead_status, tp.user_id,
              IF(DATE_ADD(COALESCE(l.reopened_at, l.created_at), INTERVAL 90 MINUTE) <= NOW(3), 1, 0) AS is_sla_expired
       FROM lead_assignments la
       JOIN leads l ON l.id = la.lead_id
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
    if (row.status !== "ASSIGNED" || row.lead_status !== "ASSIGNED") {
      await conn.rollback();
      return { ok: false, code: "LEAD_ALREADY_CLOSED" };
    }
    leadId = row.lead_id;
    isSlaExpired = Number(row.is_sla_expired) === 1;

    const [leadReset] = await conn.query<ResultSetHeader>(
      "UPDATE leads SET status = 'UNASSIGNED', processing_state = 'PENDING', processing_lock = NULL WHERE id = ? AND status = 'ASSIGNED'",
      [leadId]
    );
    if (leadReset.affectedRows !== 1) {
      await conn.rollback();
      return { ok: false, code: "LEAD_ALREADY_CLOSED" };
    }
    await conn.query(
      `UPDATE lead_assignments
       SET status = 'REJECTED', responded_at = NOW(3), rejection_reason = ?
       WHERE id = ? AND status = 'ASSIGNED'`,
      [reason ?? null, assignmentId]
    );
    await conn.query(
      "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'REJECTED', ?, ?)",
      [uuidv7(), leadId, tutorUserId, JSON.stringify({ reason: reason ?? null })]
    );
    await conn.commit();
    await writeAuditLog({
      actorId: tutorUserId,
      action: "LEAD_REJECTED",
      entityType: "leads",
      entityId: leadId,
      newValue: { assignment_id: assignmentId, reason: reason ?? null },
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  if (isSlaExpired) {
    return { ok: true, reassignedTo: null };
  }
  const next = await matchLead(leadId);
  return { ok: true, reassignedTo: next.tutorId ?? null };
}
