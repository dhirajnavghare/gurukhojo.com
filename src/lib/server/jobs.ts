import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getSiteUrl } from "@/lib/env";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { writeAuditLog } from "./auth";
import { cacheInvalidatePrefix } from "./cache";
import { getNumericSetting, isTutorAtDensityCap, notifyMainAdmins, notifyUserWithRetry } from "./governance";
import { sendEmail, sendSms } from "./integrations";
import { matchLead } from "./lead-engine";
import { computeRetryBackoffSeconds } from "./matching-utils";

export type JobName =
  | "all"
  | "expire_stale_leads"
  | "metric_recalculation"
  | "inactivity_checker"
  | "busy_expiry"
  | "otp_cleanup"
  | "penalty_reset"
  | "cooldown_window_reset"
  | "daily_lead_count_reset"
  | "waitlist_promotion"
  | "pii_retention"
  | "audit_archival"
  | "notification_retries"
  | "redaction_lock_cleanup"
  | "session_token_cleanup";

/**
 * Complete Blueprint v30 background jobs ported to MySQL for Hostinger Cron Jobs.
 * Invoked via POST /api/v1/cron/run with Authorization: Bearer <CRON_SECRET>.
 */
export async function runBackgroundJob(job: JobName) {
  const pool = getMysqlPool();
  if (!pool) return { ok: false, reason: "MYSQL_NOT_CONFIGURED" };

  // Advisory lock prevents overlapping cron runs from double-sending notifications or double-rotating leads.
  const lockConn = await pool.getConnection();
  const lockName = `gk_cron_${job}`.slice(0, 64);
  let locked = false;
  try {
    const [lockRows] = await lockConn.query<RowDataPacket[]>("SELECT GET_LOCK(?, 0) AS acquired", [lockName]);
    locked = Number(lockRows[0]?.acquired ?? 0) === 1;
    if (!locked) {
      return { ok: true, skipped: true, reason: "JOB_ALREADY_RUNNING" };
    }
    return await executeBackgroundJob(pool, job);
  } finally {
    if (locked) {
      await lockConn.query("SELECT RELEASE_LOCK(?)", [lockName]).catch(() => {});
    }
    lockConn.release();
  }
}

async function executeBackgroundJob(pool: NonNullable<ReturnType<typeof getMysqlPool>>, job: JobName) {
  const results: Record<string, unknown> = {};
  const shouldRun = (name: Exclude<JobName, "all">) => job === "all" || job === name;

  if (shouldRun("expire_stale_leads")) {
    const responseWindowMin = await getNumericSetting(pool, "lead_response_window_minutes", 30);
    const escalationHours = await getNumericSetting(pool, "lead_escalation_hours", 4);
    const expiryHours = await getNumericSetting(pool, "lead_expiry_hours", 24);
    const staleHours = await getNumericSetting(pool, "lead_stale_accepted_hours", 72);

    // 1a. Recover crashed MATCHING locks or FAILED leads older than 10 minutes (§18.3)
    const [locksReset] = await pool.query<ResultSetHeader>(
      `UPDATE leads
       SET processing_state = 'PENDING', processing_lock = NULL
       WHERE status = 'UNASSIGNED'
         AND processing_state IN ('MATCHING','FAILED')
         AND updated_at < DATE_SUB(NOW(3), INTERVAL 10 MINUTE)`
    );

    // 1a-bis. Re-dispatch unflagged UNASSIGNED + PENDING leads that were recovered or reopened
    const [pendingLeads] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM leads
       WHERE status = 'UNASSIGNED'
         AND processing_state = 'PENDING'
         AND DATE_ADD(COALESCE(reopened_at, created_at), INTERVAL 90 MINUTE) > NOW(3)
         AND (admin_notes IS NULL OR (
           admin_notes NOT LIKE '%[DUPLICATE_FLAGGED]%'
           AND admin_notes NOT LIKE '%[FRAUD_REVIEW]%'
           AND admin_notes NOT LIKE '%[ABUSE_FLAGGED:%'
         ))
       ORDER BY COALESCE(reopened_at, created_at) ASC
       LIMIT 20`
    );
    let redispatched = 0;
    for (const pl of pendingLeads) {
      const mRes = await matchLead(String(pl.id));
      if (mRes.assigned) redispatched += 1;
    }

    // 1b. Timed-out ASSIGNED assignments -> TIMEOUT + penalty + tutor_metrics sync + notify + re-match
    const [timedOut] = await pool.query<RowDataPacket[]>(
      `SELECT la.id, la.lead_id, la.tutor_id, tp.user_id, u.mobile, u.email
       FROM lead_assignments la
       JOIN leads l ON l.id = la.lead_id
       JOIN tutor_profiles tp ON tp.id = la.tutor_id
       JOIN users u ON u.id = tp.user_id
       WHERE la.status = 'ASSIGNED'
         AND l.status = 'ASSIGNED'
         AND la.assigned_at < DATE_SUB(NOW(3), INTERVAL ? MINUTE)
       LIMIT 50`,
      [responseWindowMin]
    );
    let timedOutCount = 0;
    for (const row of timedOut) {
      // Atomic status guard prevents penalizing/reassigning a lead accepted concurrently
      const [timeoutRes] = await pool.query<ResultSetHeader>(
        "UPDATE lead_assignments SET status = 'TIMEOUT' WHERE id = ? AND status = 'ASSIGNED'",
        [row.id]
      );
      if (timeoutRes.affectedRows !== 1) continue;
      timedOutCount += 1;
      await pool.query(
        `UPDATE tutor_profiles
         SET consecutive_ignores = consecutive_ignores + 1,
             penalty_expires_at = IF(consecutive_ignores + 1 >= 5, DATE_ADD(NOW(3), INTERVAL 7 DAY), penalty_expires_at),
             response_penalty_active = IF(consecutive_ignores + 1 >= 5, 1, response_penalty_active)
         WHERE id = ?`,
        [row.tutor_id]
      );
      await pool.query(
        `UPDATE tutor_metrics tm
         JOIN tutor_profiles tp ON tp.id = tm.tutor_id
         SET tm.response_penalty_active = tp.response_penalty_active
         WHERE tm.tutor_id = ?`,
        [row.tutor_id]
      );
      await notifyUserWithRetry(pool, {
        userId: row.user_id,
        mobile: row.mobile,
        email: row.email,
        type: "LEAD",
        title: "Lead Passed to Next Tutor",
        body: `Lead ${row.lead_id} was not accepted within ${responseWindowMin} minutes and was passed to the next eligible tutor.`,
        payload: { lead_id: row.lead_id },
      });
      const [requeueRes] = await pool.query<ResultSetHeader>(
        "UPDATE leads SET status = 'UNASSIGNED', processing_state = 'PENDING', processing_lock = NULL WHERE id = ? AND status = 'ASSIGNED'",
        [row.lead_id]
      );
      if (requeueRes.affectedRows === 1) {
        await matchLead(row.lead_id);
      }
    }

    // 1c. 15-minute agency offline escalation (§11.4.4, §13.1)
    const [agEsc] = await pool.query<ResultSetHeader>(
      `UPDATE leads l
       JOIN agency_profiles ap ON ap.id = l.assigned_to_agency_id
       SET l.assigned_to_agency_id = NULL,
           l.agency_routed_at = NULL,
           l.admin_notes = CONCAT(COALESCE(l.admin_notes, ''), '\n[AGENCY_ESCALATED]')
       WHERE l.status IN ('UNASSIGNED','ASSIGNED')
         AND l.agency_routed_at IS NOT NULL
         AND l.agency_routed_at < DATE_SUB(NOW(3), INTERVAL 15 MINUTE)
         AND (ap.last_active_at IS NULL OR ap.last_active_at < DATE_SUB(NOW(3), INTERVAL 15 MINUTE))`
    );
    if (agEsc.affectedRows > 0) {
      await notifyMainAdmins(
        pool,
        "Agency Lead Escalation",
        `${agEsc.affectedRows} lead(s) escalated from inactive agencies to the Main Admin queue.`
      );
    }

    // 1d. 90-minute SLA ceiling -> EXPIRED_SLA (§11.4.5, honoring reopened_at)
    const [slaRows] = await pool.query<RowDataPacket[]>(
      `SELECT l.id, sr.user_id, sr.contact_mobile, sr.contact_email
       FROM leads l
       JOIN student_requirements sr ON sr.id = l.requirement_id
       WHERE l.status IN ('UNASSIGNED','ASSIGNED')
         AND DATE_ADD(COALESCE(l.reopened_at, l.created_at), INTERVAL 90 MINUTE) <= NOW(3)
       LIMIT 50`
    );
    let expiredSlaCount = 0;
    for (const s of slaRows) {
      const [slaUpd] = await pool.query<ResultSetHeader>(
        `UPDATE leads
         SET status = 'EXPIRED_SLA', close_reason = 'SLA_CEILING_REACHED', closed_at = NOW(3)
         WHERE id = ? AND status IN ('UNASSIGNED','ASSIGNED')`,
        [s.id]
      );
      if (slaUpd.affectedRows !== 1) continue;
      expiredSlaCount += 1;
      await pool.query(
        "UPDATE lead_assignments SET status = 'TIMEOUT' WHERE lead_id = ? AND status = 'ASSIGNED'",
        [s.id]
      );
      await pool.query(
        "INSERT INTO lead_events (id, lead_id, event_type, payload) VALUES (?, ?, 'EXPIRED_SLA', NULL)",
        [uuidv7(), s.id]
      );
      if (s.user_id) {
        await notifyUserWithRetry(pool, {
          userId: s.user_id,
          mobile: s.contact_mobile,
          email: s.contact_email,
          type: "LEAD",
          title: "Lead Request Expired",
          body: "No tutor accepted within 90 minutes. You can re-submit your tuition requirement anytime.",
          payload: { lead_id: s.id },
        });
      }
    }

    // 1e. Escalation flag using dedicated escalated_at column (prevents spoofing via admin_notes)
    const [esc] = await pool.query<ResultSetHeader>(
      `UPDATE leads
       SET escalated_at = NOW(3),
           admin_notes = CONCAT(COALESCE(admin_notes, ''), '\n[ESCALATED]')
       WHERE status IN ('UNASSIGNED','ASSIGNED')
         AND COALESCE(reopened_at, created_at) < DATE_SUB(NOW(3), INTERVAL ? HOUR)
         AND escalated_at IS NULL`,
      [escalationHours]
    );
    if (esc.affectedRows > 0) {
      await writeAuditLog({
        actorId: null,
        action: "LEAD_ESCALATED",
        entityType: "leads",
        newValue: { count: esc.affectedRows, threshold_hours: escalationHours },
      });
      await notifyMainAdmins(
        pool,
        `${escalationHours}-Hour Lead Escalation Alert`,
        `${esc.affectedRows} unaccepted lead(s) crossed the ${escalationHours}-hour escalation threshold.`
      );
    }

    // 1f. Expiry -> CLOSED (configurable lead_expiry_hours, default 24h) + close stale assignments
    const [closed] = await pool.query<ResultSetHeader>(
      `UPDATE leads
       SET status = 'CLOSED', close_reason = 'NO_TUTOR_FOUND', closed_at = NOW(3)
       WHERE status IN ('UNASSIGNED','ASSIGNED')
         AND COALESCE(reopened_at, created_at) < DATE_SUB(NOW(3), INTERVAL ? HOUR)`,
      [expiryHours]
    );
    await pool.query(
      `UPDATE lead_assignments la
       JOIN leads l ON l.id = la.lead_id
       SET la.status = 'TIMEOUT'
       WHERE la.status = 'ASSIGNED' AND l.status IN ('CLOSED','EXPIRED_SLA')`
    );
    if (closed.affectedRows > 0) {
      await writeAuditLog({
        actorId: null,
        action: "LEAD_CLOSED_EXPIRED",
        entityType: "leads",
        newValue: { count: closed.affectedRows, expiry_hours: expiryHours },
      });
      await notifyMainAdmins(
        pool,
        `${expiryHours}-Hour Auto-Closed Leads`,
        `${closed.affectedRows} unaccepted lead(s) were closed after ${expiryHours} hours (NO_TUTOR_FOUND). You may reopen or manually reassign them.`
      );
    }

    // 1g. Stagnant accepted flag + tutor reminder + Main Admin alert (configurable, default 72h)
    const [staleRows] = await pool.query<RowDataPacket[]>(
      `SELECT l.id, tp.user_id, u.mobile, u.email
       FROM leads l
       JOIN tutor_profiles tp ON tp.id = l.accepted_by_tutor_id
       JOIN users u ON u.id = tp.user_id
       WHERE l.status = 'ACCEPTED'
         AND l.updated_at < DATE_SUB(NOW(3), INTERVAL ? HOUR)
         AND l.stale_flagged_at IS NULL
       LIMIT 50`,
      [staleHours]
    );
    let staleFlaggedCount = 0;
    for (const r of staleRows) {
      const [staleUpd] = await pool.query<ResultSetHeader>(
        "UPDATE leads SET stale_flagged_at = NOW(3) WHERE id = ? AND status = 'ACCEPTED' AND stale_flagged_at IS NULL",
        [r.id]
      );
      if (staleUpd.affectedRows !== 1) continue;
      staleFlaggedCount += 1;
      await notifyUserWithRetry(pool, {
        userId: r.user_id,
        mobile: r.mobile,
        email: r.email,
        type: "ALERT",
        title: `Stale Lead Reminder (${staleHours}h)`,
        body: `Please update status on your accepted GuruKhojo lead idle for over ${staleHours} hours.`,
        payload: { lead_id: r.id },
      });
    }
    if (staleFlaggedCount > 0) {
      await notifyMainAdmins(
        pool,
        `${staleHours}-Hour Stagnant Accepted Lead Alert`,
        `${staleFlaggedCount} accepted lead(s) have remained idle for over ${staleHours} hours.`
      );
    }

    results.expire_stale_leads = {
      stale_locks_reset: locksReset.affectedRows,
      timed_out: timedOutCount,
      agency_escalated_15m: agEsc.affectedRows,
      expired_sla_90m: expiredSlaCount,
      escalated_4h: esc.affectedRows,
      closed_24h: closed.affectedRows,
      stale_72h: staleFlaggedCount,
    };
  }

  if (shouldRun("metric_recalculation")) {
    const responseWindowMin = await getNumericSetting(pool, "lead_response_window_minutes", 30);
    const [stats] = await pool.query<RowDataPacket[]>(
      `SELECT
         tutor_id,
         COUNT(*) AS assigned_cnt,
         SUM(IF(responded_at IS NOT NULL AND TIMESTAMPDIFF(SECOND, assigned_at, responded_at) <= ? * 60, 1, 0)) AS responded_cnt,
         SUM(IF(status = 'ACCEPTED', 1, 0)) AS accepted_cnt,
         AVG(IF(responded_at IS NOT NULL, TIMESTAMPDIFF(SECOND, assigned_at, responded_at) / 60.0, NULL)) AS avg_resp_min
       FROM lead_assignments
       WHERE assigned_at >= DATE_SUB(NOW(3), INTERVAL 90 DAY)
       GROUP BY tutor_id`,
      [responseWindowMin]
    );
    for (const s of stats) {
      const assigned = Number(s.assigned_cnt);
      const responded = Number(s.responded_cnt);
      const accepted = Number(s.accepted_cnt);
      const respRate = assigned >= 5 ? (responded / assigned) * 100 : 50;
      const accRate = assigned >= 5 ? (accepted / assigned) * 100 : 50;
      const avgMin = s.avg_resp_min === null ? null : Number(Number(s.avg_resp_min).toFixed(2));

      await pool.query(
        `INSERT INTO tutor_metrics
           (id, tutor_id, response_rate, acceptance_rate, avg_response_time_minutes,
            leads_assigned_90d, leads_responded_90d, leads_accepted_90d, last_updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(3))
         ON DUPLICATE KEY UPDATE
           response_rate = VALUES(response_rate),
           acceptance_rate = VALUES(acceptance_rate),
           avg_response_time_minutes = VALUES(avg_response_time_minutes),
           leads_assigned_90d = VALUES(leads_assigned_90d),
           leads_responded_90d = VALUES(leads_responded_90d),
           leads_accepted_90d = VALUES(leads_accepted_90d),
           last_updated_at = NOW(3)`,
        [uuidv7(), s.tutor_id, respRate.toFixed(2), accRate.toFixed(2), avgMin, assigned, responded, accepted]
      );
      await pool.query(
        "UPDATE tutor_profiles SET response_rate = ?, acceptance_rate = ? WHERE id = ?",
        [respRate.toFixed(2), accRate.toFixed(2), s.tutor_id]
      );
    }

    // Reset tutors whose assignments aged past the rolling 90-day window back to neutral (50%)
    const [agedMetrics] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_metrics tm
       SET tm.response_rate = 50.00,
           tm.acceptance_rate = 50.00,
           tm.avg_response_time_minutes = NULL,
           tm.leads_assigned_90d = 0,
           tm.leads_responded_90d = 0,
           tm.leads_accepted_90d = 0,
           tm.last_updated_at = NOW(3)
       WHERE tm.leads_assigned_90d > 0
         AND NOT EXISTS (
           SELECT 1 FROM lead_assignments la
           WHERE la.tutor_id = tm.tutor_id
             AND la.assigned_at >= DATE_SUB(NOW(3), INTERVAL 90 DAY)
         )`
    );
    await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles tp
       SET tp.response_rate = 50.00, tp.acceptance_rate = 50.00
       WHERE (tp.response_rate <> 50.00 OR tp.acceptance_rate <> 50.00)
         AND NOT EXISTS (
           SELECT 1 FROM lead_assignments la
           WHERE la.tutor_id = tp.id
             AND la.assigned_at >= DATE_SUB(NOW(3), INTERVAL 90 DAY)
         )`
    );

    results.metric_recalculation = {
      updated_tutors: stats.length,
      aged_out_reset: agedMetrics.affectedRows,
      response_window_minutes: responseWindowMin,
    };
  }

  if (shouldRun("inactivity_checker")) {
    const inactivityDays = await getNumericSetting(pool, "tutor_inactivity_days", 90);
    const [inactive] = await pool.query<RowDataPacket[]>(
      `SELECT tp.id, tp.user_id, u.mobile, u.email
       FROM tutor_profiles tp
       JOIN users u ON u.id = tp.user_id
       WHERE COALESCE(tp.last_login_at, tp.created_at) < DATE_SUB(NOW(3), INTERVAL ? DAY)
         AND tp.is_inactive = 0 AND tp.deleted_at IS NULL`,
      [inactivityDays]
    );
    const baseUrl = getSiteUrl();
    const reactivationLink = `${baseUrl}/auth?next=/tutor`;
    let markedInactive = 0;
    for (const row of inactive) {
      const [inactUpd] = await pool.query<ResultSetHeader>(
        "UPDATE tutor_profiles SET is_inactive = 1 WHERE id = ? AND is_inactive = 0",
        [row.id]
      );
      if (inactUpd.affectedRows !== 1) continue;
      markedInactive += 1;
      await notifyUserWithRetry(pool, {
        userId: row.user_id,
        mobile: row.mobile,
        email: row.email,
        type: "SYSTEM",
        title: "Account Marked Inactive",
        body: `No login in ${inactivityDays} days. Tap to log in and reactivate your tutor dashboard: ${reactivationLink}`,
      });
    }
    results.inactivity_checker = { marked_inactive: markedInactive, threshold_days: inactivityDays };
  }

  if (shouldRun("busy_expiry")) {
    const busyMaxHours = await getNumericSetting(pool, "tutor_busy_max_hours", 24);
    const [r] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles
       SET availability_status = 'AVAILABLE', busy_since = NULL
       WHERE availability_status = 'BUSY'
         AND busy_since < DATE_SUB(NOW(3), INTERVAL ? HOUR)`,
      [busyMaxHours]
    );
    if (r.affectedRows > 0) {
      cacheInvalidatePrefix("search:tutors:");
    }
    results.busy_expiry = { cleared_busy: r.affectedRows, max_hours: busyMaxHours };
  }

  if (shouldRun("otp_cleanup")) {
    // Keep ALL OTP rows (consumed, invalidated, expired, exhausted) for 1 hour so both
    // otp_hourly_limit COUNT(*) and checkOtpFailureStreak() cannot be bypassed by deletion.
    const [r] = await pool.query<ResultSetHeader>(
      "DELETE FROM otp_verifications WHERE created_at < DATE_SUB(NOW(3), INTERVAL 1 HOUR) AND (expires_at < NOW(3) OR verified = 1)"
    );
    results.otp_cleanup = { deleted: r.affectedRows };
  }

  if (shouldRun("session_token_cleanup")) {
    const [sessRes] = await pool.query<ResultSetHeader>(
      `DELETE FROM sessions
       WHERE (expires_at < DATE_SUB(NOW(3), INTERVAL 7 DAY))
          OR (revoked_at IS NOT NULL AND revoked_at < DATE_SUB(NOW(3), INTERVAL 7 DAY))`
    );
    const [prtRes] = await pool.query<ResultSetHeader>(
      `DELETE FROM password_reset_tokens
       WHERE (expires_at < DATE_SUB(NOW(3), INTERVAL 1 DAY))
          OR (used_at IS NOT NULL AND used_at < DATE_SUB(NOW(3), INTERVAL 1 DAY))`
    );
    const [blRes] = await pool.query<ResultSetHeader>(
      "DELETE FROM student_blacklist WHERE is_permanent = 0 AND expires_at IS NOT NULL AND expires_at < NOW(3)"
    );
    results.session_token_cleanup = {
      deleted_sessions: sessRes.affectedRows,
      deleted_reset_tokens: prtRes.affectedRows,
      deleted_expired_blacklist: blRes.affectedRows,
    };
  }

  if (shouldRun("penalty_reset")) {
    // §16.3: Activate missing penalties FIRST before clearing elapsed penalties so consecutive_ignores >= 5 isn't cleared prematurely.
    const [activatedRes] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles
       SET response_penalty_active = 1, penalty_expires_at = DATE_ADD(NOW(3), INTERVAL 7 DAY)
       WHERE consecutive_ignores >= 5 AND penalty_expires_at IS NULL`
    );
    const [resetRes] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles
       SET response_penalty_active = 0, penalty_expires_at = NULL, consecutive_ignores = 0
       WHERE response_penalty_active = 1
         AND penalty_expires_at IS NOT NULL
         AND penalty_expires_at <= NOW(3)`
    );
    await pool.query(
      `UPDATE tutor_metrics tm
       JOIN tutor_profiles tp ON tp.id = tm.tutor_id
       SET tm.response_penalty_active = tp.response_penalty_active
       WHERE tm.response_penalty_active <> tp.response_penalty_active`
    );
    results.penalty_reset = { reset: resetRes.affectedRows, activated: activatedRes.affectedRows };
  }

  if (shouldRun("cooldown_window_reset")) {
    const [r] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles
       SET lead_count_window = 0, lead_window_reset_at = NOW(3)
       WHERE lead_window_reset_at IS NOT NULL AND lead_window_reset_at <= NOW(3)`
    );
    results.cooldown_window_reset = { reset: r.affectedRows };
  }

  if (shouldRun("daily_lead_count_reset")) {
    const [r] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles
       SET lead_count_today = 0,
           lead_day_date = DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE))
       WHERE lead_day_date IS NULL
          OR lead_day_date < DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE))`
    );
    results.daily_lead_count_reset = { reset: r.affectedRows };
  }

  if (shouldRun("waitlist_promotion")) {
    const [waitlisted] = await pool.query<RowDataPacket[]>(
      `SELECT tp.id AS tutor_id, tp.user_id, u.mobile, u.email
       FROM tutor_profiles tp
       JOIN users u ON u.id = tp.user_id
       WHERE u.account_status = 'WAITLIST' AND u.deleted_at IS NULL AND tp.deleted_at IS NULL
       ORDER BY tp.created_at ASC
       LIMIT 50`
    );
    let promoted = 0;
    const promotedByBucket = new Map<string, number>();
    for (const w of waitlisted) {
      // Single bucket density-cap query (removes redundant isTutorAtDensityCap N+1 check)
      const [buckets] = await pool.query<RowDataPacket[]>(
        `SELECT dc.subject_id, dc.level_id, dc.pincode, dc.max_tutors,
                (
                  SELECT COUNT(DISTINCT tp2.id)
                  FROM tutor_profiles tp2
                  JOIN users u2 ON u2.id = tp2.user_id
                  JOIN tutor_subjects ts2 ON ts2.tutor_id = tp2.id
                  JOIN tutor_service_areas tsa2 ON tsa2.tutor_id = tp2.id
                  WHERE u2.account_status = 'ACTIVE' AND u2.deleted_at IS NULL AND tp2.deleted_at IS NULL
                    AND ts2.subject_id = dc.subject_id AND ts2.level_id = dc.level_id AND tsa2.pincode = dc.pincode
                ) AS active_count
         FROM tutor_subjects ts
         JOIN tutor_service_areas tsa ON tsa.tutor_id = ts.tutor_id
         JOIN tutor_density_caps dc
           ON dc.subject_id = ts.subject_id AND dc.level_id = ts.level_id AND dc.pincode = tsa.pincode
         WHERE ts.tutor_id = ?`,
        [w.tutor_id]
      );
      const wouldExceed = buckets.some((b) => {
        const key = `${b.subject_id}|${b.level_id}|${b.pincode}`;
        const pending = promotedByBucket.get(key) ?? 0;
        return Number(b.active_count) + pending >= Number(b.max_tutors);
      });
      if (wouldExceed) continue;

      const [promoRes] = await pool.query<ResultSetHeader>(
        "UPDATE users SET account_status = 'UNDER_REVIEW' WHERE id = ? AND account_status = 'WAITLIST'",
        [w.user_id]
      );
      if (promoRes.affectedRows !== 1) continue;
      for (const b of buckets) {
        const key = `${b.subject_id}|${b.level_id}|${b.pincode}`;
        promotedByBucket.set(key, (promotedByBucket.get(key) ?? 0) + 1);
      }
      await notifyUserWithRetry(pool, {
        userId: w.user_id,
        mobile: w.mobile,
        email: w.email,
        type: "VERIFICATION",
        title: "Waitlist Slot Opened",
        body: "Your tutor profile has been promoted from Waitlist to Under Review.",
      });
      promoted += 1;
    }
    results.waitlist_promotion = { promoted, scanned: waitlisted.length };
  }

  if (shouldRun("pii_retention")) {
    const months = await getNumericSetting(pool, "student_pii_retention_months", 12);
    const [anon] = await pool.query<ResultSetHeader>(
      `UPDATE student_requirements sr
       JOIN leads l ON l.requirement_id = sr.id
       SET sr.contact_name = 'REDACTED',
           sr.contact_mobile = IF(sr.contact_mobile IS NULL, NULL, 'REDACTED'),
           sr.contact_email = IF(sr.contact_email IS NULL, NULL, 'REDACTED'),
           sr.latitude = NULL,
           sr.longitude = NULL,
           sr.pincode = NULL,
           sr.preferred_timing = NULL
       WHERE l.status IN ('CLOSED','EXPIRED_SLA')
         AND COALESCE(l.closed_at, l.updated_at) < DATE_SUB(NOW(3), INTERVAL ? MONTH)
         AND (
           (sr.contact_mobile IS NOT NULL AND sr.contact_mobile <> 'REDACTED')
           OR (sr.contact_email IS NOT NULL AND sr.contact_email <> 'REDACTED')
         )`,
      [months]
    );
    results.pii_retention = { anonymised_requirements: anon.affectedRows, retention_months: months };
  }

  if (shouldRun("audit_archival")) {
    // audit_logs is immutable via trg_audit_no_delete — report export-ready rows safely
    const months = await getNumericSetting(pool, "audit_log_retention_months", 12);
    const [[row]] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM audit_logs WHERE created_at < DATE_SUB(NOW(3), INTERVAL ? MONTH)",
      [months]
    );
    results.audit_archival = {
      export_ready_rows: Number(row?.cnt ?? 0),
      retention_months: months,
      note: "Export older rows to cold storage via mysqldump --where; in-DB rows stay immutable.",
    };
  }

  if (shouldRun("notification_retries")) {
    const [due] = await pool.query<RowDataPacket[]>(
      `SELECT nd.id, nd.notification_id, nd.channel, nd.attempt_count, u.mobile, u.email, u.id AS user_id, n.type, n.title, n.body
       FROM notification_deliveries nd
       JOIN notifications n ON n.id = nd.notification_id
       JOIN users u ON u.id = n.user_id
       WHERE nd.status IN ('PENDING','RETRYING')
         AND nd.next_retry_at <= NOW(3)
         AND (
           (nd.channel = 'SMS' AND u.mobile IS NOT NULL AND u.mobile <> '')
           OR (nd.channel = 'EMAIL' AND u.email IS NOT NULL AND u.email <> '')
         )
       LIMIT 50`
    );
    let sent = 0;
    let failedFinal = 0;
    for (const d of due) {
      const attempt = Number(d.attempt_count) + 1;
      let delivered = false;
      if (d.channel === "EMAIL") {
        const emailRes = await sendEmail({
          to: d.email,
          subject: d.title || "GuruKhojo Notification",
          text: d.body,
        });
        delivered = emailRes.delivered;
      } else {
        const tpl =
          d.type === "LEAD"
            ? process.env.MSG91_TEMPLATE_ID_LEAD
            : d.type === "VERIFICATION"
            ? process.env.MSG91_TEMPLATE_ID_VERIFICATION
            : d.type === "ALERT"
            ? process.env.MSG91_TEMPLATE_ID_ALERT
            : process.env.MSG91_TEMPLATE_ID_SYSTEM;
        const smsRes = await sendSms({ mobile: d.mobile, message: d.body, templateId: tpl });
        delivered = smsRes.delivered;
      }
      if (delivered) {
        await pool.query(
          `UPDATE notification_deliveries
           SET status = 'SENT', attempt_count = ?, last_attempt_at = NOW(3), delivered_at = NOW(3), next_retry_at = NULL
           WHERE id = ? AND status IN ('PENDING','RETRYING')`,
          [attempt, d.id]
        );
        sent += 1;
      } else {
        const nextDelay = computeRetryBackoffSeconds(attempt);
        if (nextDelay === null) {
          await pool.query(
            `UPDATE notification_deliveries
             SET status = 'FAILED', attempt_count = ?, last_attempt_at = NOW(3), next_retry_at = NULL,
                 error_message = ?
             WHERE id = ? AND status IN ('PENDING','RETRYING')`,
            [attempt, `${d.channel} retries exhausted — fell back to in-app`, d.id]
          );
          await notifyMainAdmins(
            pool,
            `${d.channel} Delivery Failed (Retries Exhausted)`,
            `Notification ${d.notification_id} fell back to in-app after ${attempt} attempts.`
          );
          failedFinal += 1;
        } else {
          await pool.query(
            `UPDATE notification_deliveries
             SET status = 'RETRYING', attempt_count = ?, last_attempt_at = NOW(3),
                 next_retry_at = DATE_ADD(NOW(3), INTERVAL ? SECOND)
             WHERE id = ? AND status IN ('PENDING','RETRYING')`,
            [attempt, nextDelay, d.id]
          );
        }
      }
    }
    results.notification_retries = { processed: due.length, sent, failed_final: failedFinal };
  }

  if (shouldRun("redaction_lock_cleanup")) {
    const [r] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_documents
       SET redaction_locked_by = NULL, redaction_locked_at = NULL
       WHERE redaction_locked_by IS NOT NULL
         AND COALESCE(redaction_locked_at, updated_at) < DATE_SUB(NOW(3), INTERVAL 10 MINUTE)`
    );
    results.redaction_lock_cleanup = { unlocked: r.affectedRows };
  }

  return { ok: true, results };
}
