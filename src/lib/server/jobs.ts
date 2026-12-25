import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { matchLead } from "./lead-engine";

export type JobName =
  | "all"
  | "expire_stale_leads"
  | "metric_recalculation"
  | "inactivity_checker"
  | "busy_expiry"
  | "otp_cleanup"
  | "penalty_reset"
  | "cooldown_window_reset"
  | "daily_lead_count_reset";

/**
 * All 8 Blueprint v30 / v14 background jobs ported to MySQL.
 * Triggered via Hostinger Cron hitting POST /api/v1/cron/run with CRON_SECRET.
 */
export async function runBackgroundJob(job: JobName) {
  const pool = getMysqlPool();
  if (!pool) return { ok: false, reason: "MYSQL_NOT_CONFIGURED" };

  const results: Record<string, unknown> = {};
  const shouldRun = (name: Exclude<JobName, "all">) => job === "all" || job === name;

  if (shouldRun("expire_stale_leads")) {
    // 1a. Timed-out 30-min ASSIGNED assignments -> TIMEOUT + penalty counter + re-match
    const [timedOut] = await pool.query<RowDataPacket[]>(
      `SELECT id, lead_id, tutor_id FROM lead_assignments
       WHERE status = 'ASSIGNED' AND assigned_at < DATE_SUB(NOW(3), INTERVAL 30 MINUTE)
       LIMIT 50`
    );
    for (const row of timedOut) {
      await pool.query("UPDATE lead_assignments SET status = 'TIMEOUT' WHERE id = ?", [row.id]);
      await pool.query(
        `UPDATE tutor_profiles
         SET consecutive_ignores = consecutive_ignores + 1,
             penalty_expires_at = IF(consecutive_ignores + 1 >= 5, DATE_ADD(NOW(3), INTERVAL 7 DAY), penalty_expires_at),
             response_penalty_active = IF(consecutive_ignores + 1 >= 5, 1, response_penalty_active)
         WHERE id = ?`,
        [row.tutor_id]
      );
      await pool.query(
        "UPDATE leads SET status = 'UNASSIGNED', processing_state = 'PENDING' WHERE id = ?",
        [row.lead_id]
      );
      await matchLead(row.lead_id);
    }

    // 1b. 4h escalation flag
    const [esc] = await pool.query<ResultSetHeader>(
      `UPDATE leads
       SET admin_notes = CONCAT(COALESCE(admin_notes, ''), '\n[ESCALATED]')
       WHERE status IN ('UNASSIGNED','ASSIGNED')
         AND created_at < DATE_SUB(NOW(3), INTERVAL 4 HOUR)
         AND (admin_notes IS NULL OR admin_notes NOT LIKE '%[ESCALATED]%')`
    );

    // 1c. 24h expiry -> CLOSED
    const [closed] = await pool.query<ResultSetHeader>(
      `UPDATE leads
       SET status = 'CLOSED', close_reason = 'NO_TUTOR_FOUND'
       WHERE status IN ('UNASSIGNED','ASSIGNED')
         AND created_at < DATE_SUB(NOW(3), INTERVAL 24 HOUR)`
    );

    // 1d. 72h stagnant accepted flag
    const [stale] = await pool.query<ResultSetHeader>(
      `UPDATE leads
       SET stale_flagged_at = NOW(3)
       WHERE status = 'ACCEPTED'
         AND updated_at < DATE_SUB(NOW(3), INTERVAL 72 HOUR)
         AND stale_flagged_at IS NULL`
    );

    results.expire_stale_leads = {
      timed_out: timedOut.length,
      escalated_4h: esc.affectedRows,
      closed_24h: closed.affectedRows,
      stale_72h: stale.affectedRows,
    };
  }

  if (shouldRun("metric_recalculation")) {
    const [stats] = await pool.query<RowDataPacket[]>(
      `SELECT
         tutor_id,
         COUNT(*) AS assigned_cnt,
         SUM(IF(responded_at IS NOT NULL, 1, 0)) AS responded_cnt,
         SUM(IF(status = 'ACCEPTED', 1, 0)) AS accepted_cnt
       FROM lead_assignments
       WHERE assigned_at >= DATE_SUB(NOW(3), INTERVAL 90 DAY)
       GROUP BY tutor_id`
    );
    for (const s of stats) {
      const assigned = Number(s.assigned_cnt);
      const respRate = assigned >= 5 ? (Number(s.responded_cnt) / assigned) * 100 : 50;
      const accRate = assigned >= 5 ? (Number(s.accepted_cnt) / assigned) * 100 : 50;
      await pool.query(
        "UPDATE tutor_profiles SET response_rate = ?, acceptance_rate = ? WHERE id = ?",
        [respRate.toFixed(2), accRate.toFixed(2), s.tutor_id]
      );
    }
    results.metric_recalculation = { updated_tutors: stats.length };
  }

  if (shouldRun("inactivity_checker")) {
    const [r] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles
       SET is_inactive = 1
       WHERE last_login_at < DATE_SUB(NOW(3), INTERVAL 90 DAY)
         AND is_inactive = 0 AND deleted_at IS NULL`
    );
    results.inactivity_checker = { marked_inactive: r.affectedRows };
  }

  if (shouldRun("busy_expiry")) {
    const [r] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles
       SET availability_status = 'AVAILABLE', busy_since = NULL
       WHERE availability_status = 'BUSY'
         AND busy_since < DATE_SUB(NOW(3), INTERVAL 24 HOUR)`
    );
    results.busy_expiry = { cleared_busy: r.affectedRows };
  }

  if (shouldRun("otp_cleanup")) {
    const [r] = await pool.query<ResultSetHeader>(
      "DELETE FROM otp_verifications WHERE expires_at < NOW(3) OR verified = 1"
    );
    results.otp_cleanup = { deleted: r.affectedRows };
  }

  if (shouldRun("penalty_reset")) {
    const [r] = await pool.query<ResultSetHeader>(
      `UPDATE tutor_profiles
       SET response_penalty_active = 0, penalty_expires_at = NULL, consecutive_ignores = 0
       WHERE response_penalty_active = 1
         AND (penalty_expires_at IS NULL OR penalty_expires_at <= NOW(3) OR response_rate >= 60)`
    );
    results.penalty_reset = { reset: r.affectedRows };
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
      "UPDATE tutor_profiles SET lead_count_today = 0, lead_day_date = CURDATE()"
    );
    results.daily_lead_count_reset = { reset: r.affectedRows };
  }

  return { ok: true, results };
}
