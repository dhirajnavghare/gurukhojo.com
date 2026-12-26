import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isAgencyScopedStaff, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";
import { cacheStats } from "@/lib/server/cache";
import { getNumericSetting } from "@/lib/server/governance";
import { isSmtpConfigured } from "@/lib/server/integrations";
import {
  getApiLatencyStats,
  getDbLatencyStats,
  getOtpDeliveryStats,
  recordDbLatency,
} from "@/lib/server/metrics";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN", "STAFF"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({
      active_tutors: 232,
      pending_verification: 3,
      manual_redaction_pending: 2,
      stale_leads_72h: 1,
      escalated_leads_4h: 1,
      open_leads: 54,
      converted_leads: 19,
      pipeline: { UNASSIGNED: 8, ASSIGNED: 14, ACCEPTED: 21, DEMO_SCHEDULED: 11, CONVERTED: 19 },
      system_health: {
        db_ping_ms: null,
        latency: { search_api: getApiLatencyStats(), db: getDbLatencyStats() },
        lead_assignment: { assigned_leads_30d: 0, avg_seconds: null, max_seconds: null },
        otp_delivery: getOtpDeliveryStats(),
        sms_delivery: { sent_30d: 0, failed_30d: 0, rate_pct: null },
        email_delivery: { sent_30d: 0, failed_30d: 0, rate_pct: null },
        job_queue: { notification_pending: 0, unassigned_pending_leads: 0, total_depth: 0 },
        clamav_queue: { pending_docs: 0, oldest_age_seconds: 0 },
        cache: cacheStats(),
        providers: {
          sms_configured: Boolean(process.env.MSG91_AUTH_KEY),
          smtp_configured: isSmtpConfigured(),
          clamav_configured: Boolean(process.env.CLAMAV_HOST),
        },
      },
      source: "demo",
    });
  }

  if (auth.user.role === "STAFF" && (await isAgencyScopedStaff(pool, auth.user.sub))) {
    return apiError(
      "FORBIDDEN",
      "Platform-wide KPI metrics are restricted to Main Admin and platform staff.",
      403
    );
  }

  const pingStart = performance.now();
  await pool.query("SELECT 1");
  const dbPingMs = Math.round((performance.now() - pingStart) * 10) / 10;
  recordDbLatency(dbPingMs);

  const [pipelineRows] = await pool.query<RowDataPacket[]>(
    "SELECT status, COUNT(*) AS cnt FROM leads WHERE deleted_at IS NULL GROUP BY status"
  );
  const pipeline: Record<string, number> = {};
  for (const r of pipelineRows) pipeline[r.status] = Number(r.cnt);

  const [[activeTutors]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     WHERE tp.is_verified = 1 AND u.account_status = 'ACTIVE' AND tp.is_inactive = 0 AND tp.deleted_at IS NULL AND u.deleted_at IS NULL`
  );
  const staleAcceptedHours = Math.max(1, await getNumericSetting(pool, "lead_stale_accepted_hours", 72));
  const [[pendingVer]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM users WHERE account_status IN ('PENDING','UNDER_REVIEW') AND role = 'TUTOR' AND deleted_at IS NULL"
  );
  const [[redaction]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM tutor_documents WHERE status = 'MANUAL_REDACTION_REQUIRED'"
  );
  const [[stale]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM leads WHERE status = 'ACCEPTED' AND updated_at < DATE_SUB(NOW(3), INTERVAL ? HOUR) AND deleted_at IS NULL",
    [staleAcceptedHours]
  );
  const [[esc]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM leads WHERE admin_notes LIKE '%[ESCALATED]%' AND status NOT IN ('CLOSED','CONVERTED') AND deleted_at IS NULL"
  );
  const [[tutorPerf]] = await pool.query<RowDataPacket[]>(
    `SELECT COALESCE(AVG(tp.response_rate), 0) AS avg_response_rate,
            COALESCE(AVG(tp.acceptance_rate), 0) AS avg_acceptance_rate
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     WHERE tp.is_verified = 1 AND u.account_status = 'ACTIVE' AND tp.deleted_at IS NULL`
  );
  const [[respTime]] = await pool.query<RowDataPacket[]>(
    `SELECT COALESCE(AVG(TIMESTAMPDIFF(SECOND, assigned_at, responded_at)), 0) / 60 AS avg_minutes
     FROM lead_assignments
     WHERE responded_at IS NOT NULL
       AND assigned_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)`
  );
  const [[complaints]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status IN ('WARNING_ISSUED','RESOLVED_NO_ACTION','SUSPENDED','CLOSED') THEN 1 ELSE 0 END) AS resolved
     FROM complaints
     WHERE deleted_at IS NULL`
  );
  const [fairnessRows] = await pool.query<RowDataPacket[]>(
    `SELECT la.tutor_id, u.full_name AS tutor_name,
            COUNT(*) AS cnt_30d,
            SUM(IF(la.assigned_at >= DATE_SUB(NOW(3), INTERVAL 7 DAY), 1, 0)) AS cnt_7d
     FROM lead_assignments la
     JOIN tutor_profiles tp ON tp.id = la.tutor_id
     JOIN users u ON u.id = tp.user_id
     WHERE la.assigned_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)
     GROUP BY la.tutor_id, u.full_name
     ORDER BY cnt_30d DESC`
  );
  const hourlyCooldownMax = Math.max(1, await getNumericSetting(pool, "tutor_cooldown_hourly_max", 3));
  const [[cooldownStats]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS tutors_in_cooldown
     FROM tutor_profiles
     WHERE lead_count_window >= ?
       AND lead_window_reset_at IS NOT NULL
       AND lead_window_reset_at > NOW(3)`,
    [hourlyCooldownMax]
  );
  const [[timeoutStats]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS timeouts_30d
     FROM lead_assignments
     WHERE status = 'TIMEOUT'
       AND assigned_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)`
  );
  const [[reassignStats]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS admin_reassignments_30d
     FROM audit_logs
     WHERE action = 'LEAD_ADMIN_REASSIGN'
       AND created_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)`
  );
  const [waitlistGroups] = await pool.query<RowDataPacket[]>(
    `SELECT s.name AS subject_name, tsa.pincode, COUNT(DISTINCT tp.id) AS waitlisted_count
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     JOIN tutor_subjects ts ON ts.tutor_id = tp.id
     JOIN subjects s ON s.id = ts.subject_id
     JOIN tutor_service_areas tsa ON tsa.tutor_id = tp.id
     WHERE u.account_status = 'WAITLIST' AND u.deleted_at IS NULL AND tp.deleted_at IS NULL
     GROUP BY s.name, tsa.pincode
     ORDER BY waitlisted_count DESC
     LIMIT 15`
  );
  const distCounts = fairnessRows.map((r) => Number(r.cnt_30d));
  const distTotal = distCounts.reduce((s, v) => s + v, 0);
  const distAvg = distCounts.length > 0 ? distTotal / distCounts.length : 0;
  const distMax = distCounts.length > 0 ? Math.max(...distCounts) : 0;
  const distMin = distCounts.length > 0 ? Math.min(...distCounts) : 0;
  const complaintTotal = Number(complaints?.total ?? 0);
  const complaintResolved = Number(complaints?.resolved ?? 0);

  const [cityMetrics] = await pool.query<RowDataPacket[]>(
    `SELECT c.id, c.name AS city_name, c.is_active,
            (SELECT COUNT(*) FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id
             WHERE tp.city_id = c.id AND tp.is_verified = 1 AND u.account_status = 'ACTIVE' AND tp.deleted_at IS NULL AND u.deleted_at IS NULL) AS active_tutors,
            (SELECT COUNT(*) FROM leads l JOIN student_requirements sr ON sr.id = l.requirement_id JOIN areas a ON a.id = sr.area_id
             WHERE a.city_id = c.id AND l.deleted_at IS NULL) AS total_leads,
            (SELECT COUNT(*) FROM leads l JOIN student_requirements sr ON sr.id = l.requirement_id JOIN areas a ON a.id = sr.area_id
             WHERE a.city_id = c.id AND l.deleted_at IS NULL AND l.status IN ('UNASSIGNED','ASSIGNED','ACCEPTED','DEMO_SCHEDULED')) AS open_leads,
            (SELECT COUNT(*) FROM leads l JOIN student_requirements sr ON sr.id = l.requirement_id JOIN areas a ON a.id = sr.area_id
             WHERE a.city_id = c.id AND l.deleted_at IS NULL AND l.status = 'CONVERTED') AS converted_leads
     FROM cities c
     ORDER BY c.is_active DESC, c.name ASC
     LIMIT 25`
  );
  const [agencyMetrics] = await pool.query<RowDataPacket[]>(
    `SELECT ap.id, ap.agency_name,
            (SELECT COUNT(*) FROM tutor_profiles tp WHERE tp.agency_id = ap.id AND tp.deleted_at IS NULL) AS tutors_count,
            (SELECT COUNT(*) FROM leads l WHERE l.assigned_to_agency_id = ap.id AND l.deleted_at IS NULL) AS total_leads,
            (SELECT COUNT(*) FROM leads l WHERE l.assigned_to_agency_id = ap.id AND l.deleted_at IS NULL AND l.status IN ('UNASSIGNED','ASSIGNED','ACCEPTED','DEMO_SCHEDULED')) AS open_leads,
            (SELECT COUNT(*) FROM leads l WHERE l.assigned_to_agency_id = ap.id AND l.deleted_at IS NULL AND l.status = 'CONVERTED') AS converted_leads
     FROM agency_profiles ap
     WHERE ap.deleted_at IS NULL
     ORDER BY tutors_count DESC, ap.agency_name ASC
     LIMIT 25`
  );

  // §15.6 Platform Monitoring (lightweight indexed aggregates; zero extra per-request writes)
  const [[leadAssignTime]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS assigned_leads_30d,
            AVG(TIMESTAMPDIFF(SECOND, l.created_at, first_la.first_assigned_at)) AS avg_seconds,
            MAX(TIMESTAMPDIFF(SECOND, l.created_at, first_la.first_assigned_at)) AS max_seconds
     FROM leads l
     JOIN (
       SELECT lead_id, MIN(assigned_at) AS first_assigned_at
       FROM lead_assignments
       WHERE assigned_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)
       GROUP BY lead_id
     ) first_la ON first_la.lead_id = l.id
     WHERE l.deleted_at IS NULL
       AND l.created_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)
       AND first_la.first_assigned_at >= l.created_at`
  );
  const [deliveryRows] = await pool.query<RowDataPacket[]>(
    `SELECT nd.channel, nd.status, COUNT(*) AS cnt
     FROM notification_deliveries nd
     JOIN notifications n ON n.id = nd.notification_id
     WHERE n.created_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)
     GROUP BY nd.channel, nd.status`
  );
  const [[pendingLeadsRow]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt
     FROM leads
     WHERE status = 'UNASSIGNED' AND processing_state = 'PENDING' AND deleted_at IS NULL`
  );
  const [[clamavRow]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS pending_docs,
            COALESCE(TIMESTAMPDIFF(SECOND, MIN(created_at), NOW(3)), 0) AS oldest_age_seconds
     FROM tutor_documents
     WHERE virus_scan_ok = 0 AND status = 'PENDING'`
  );

  let smsSent = 0;
  let smsFailed = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let notifPending = 0;
  for (const r of deliveryRows) {
    const ch = String(r.channel);
    const st = String(r.status);
    const cnt = Number(r.cnt ?? 0);
    if (st === "PENDING" || st === "RETRYING") notifPending += cnt;
    if (ch === "SMS" && st === "SENT") smsSent += cnt;
    if (ch === "SMS" && st === "FAILED") smsFailed += cnt;
    if (ch === "EMAIL" && st === "SENT") emailSent += cnt;
    if (ch === "EMAIL" && st === "FAILED") emailFailed += cnt;
  }
  const smsTotal = smsSent + smsFailed;
  const emailTotal = emailSent + emailFailed;
  const unassignedPendingLeads = Number(pendingLeadsRow?.cnt ?? 0);

  const openLeadsCount =
    Number(pipeline.UNASSIGNED ?? 0) +
    Number(pipeline.ASSIGNED ?? 0) +
    Number(pipeline.ACCEPTED ?? 0) +
    Number(pipeline.DEMO_SCHEDULED ?? 0);
  const convertedLeadsCount = Number(pipeline.CONVERTED ?? 0);

  return NextResponse.json({
    active_tutors: Number(activeTutors.cnt),
    pending_verification: Number(pendingVer.cnt),
    manual_redaction_pending: Number(redaction.cnt),
    open_leads: openLeadsCount,
    converted_leads: convertedLeadsCount,
    stale_leads_72h: Number(stale.cnt),
    escalated_leads_4h: Number(esc.cnt),
    avg_response_time_minutes: Math.round(Number(respTime?.avg_minutes ?? 0) * 10) / 10,
    avg_response_rate: Math.round(Number(tutorPerf?.avg_response_rate ?? 0) * 10) / 10,
    avg_acceptance_rate: Math.round(Number(tutorPerf?.avg_acceptance_rate ?? 0) * 10) / 10,
    complaint_total: complaintTotal,
    complaint_resolved: complaintResolved,
    complaint_resolution_rate:
      complaintTotal > 0 ? Math.round((complaintResolved / complaintTotal) * 1000) / 10 : 100,
    fairness: {
      tutors_assigned_30d: distCounts.length,
      total_assignments_30d: distTotal,
      avg_per_tutor: Math.round(distAvg * 10) / 10,
      min_per_tutor: distMin,
      max_per_tutor: distMax,
      max_to_avg_ratio: distAvg > 0 ? Math.round((distMax / distAvg) * 100) / 100 : 1,
      tutors_in_cooldown: Number(cooldownStats?.tutors_in_cooldown ?? 0),
      timeouts_30d: Number(timeoutStats?.timeouts_30d ?? 0),
      admin_reassignments_30d: Number(reassignStats?.admin_reassignments_30d ?? 0),
      per_tutor: fairnessRows.slice(0, 10).map((r) => ({
        tutor_id: String(r.tutor_id),
        tutor_name: String(r.tutor_name || "Tutor"),
        cnt_7d: Number(r.cnt_7d ?? 0),
        cnt_30d: Number(r.cnt_30d ?? 0),
      })),
      waitlisted_by_subject_pincode: waitlistGroups.map((w) => ({
        subject_name: String(w.subject_name),
        pincode: String(w.pincode),
        waitlisted_count: Number(w.waitlisted_count ?? 0),
      })),
    },
    city_metrics: cityMetrics.map((c) => {
      const total = Number(c.total_leads ?? 0);
      const converted = Number(c.converted_leads ?? 0);
      return {
        id: String(c.id),
        city_name: String(c.city_name),
        is_active: Boolean(c.is_active),
        active_tutors: Number(c.active_tutors ?? 0),
        total_leads: total,
        open_leads: Number(c.open_leads ?? 0),
        converted_leads: converted,
        conversion_rate: total > 0 ? Math.round((converted / total) * 1000) / 10 : null,
      };
    }),
    agency_metrics: agencyMetrics.map((a) => {
      const total = Number(a.total_leads ?? 0);
      const converted = Number(a.converted_leads ?? 0);
      return {
        id: String(a.id),
        agency_name: String(a.agency_name),
        tutors_count: Number(a.tutors_count ?? 0),
        total_leads: total,
        open_leads: Number(a.open_leads ?? 0),
        converted_leads: converted,
        conversion_rate: total > 0 ? Math.round((converted / total) * 1000) / 10 : null,
      };
    }),
    system_health: {
      db_ping_ms: dbPingMs,
      latency: {
        search_api: getApiLatencyStats(),
        db: getDbLatencyStats(),
      },
      lead_assignment: {
        assigned_leads_30d: Number(leadAssignTime?.assigned_leads_30d ?? 0),
        avg_seconds:
          leadAssignTime?.avg_seconds === null || leadAssignTime?.avg_seconds === undefined
            ? null
            : Math.round(Number(leadAssignTime.avg_seconds) * 10) / 10,
        max_seconds:
          leadAssignTime?.max_seconds === null || leadAssignTime?.max_seconds === undefined
            ? null
            : Number(leadAssignTime.max_seconds),
      },
      otp_delivery: getOtpDeliveryStats(),
      sms_delivery: {
        sent_30d: smsSent,
        failed_30d: smsFailed,
        rate_pct: smsTotal > 0 ? Math.round((smsSent / smsTotal) * 1000) / 10 : null,
      },
      email_delivery: {
        sent_30d: emailSent,
        failed_30d: emailFailed,
        rate_pct: emailTotal > 0 ? Math.round((emailSent / emailTotal) * 1000) / 10 : null,
      },
      job_queue: {
        notification_pending: notifPending,
        unassigned_pending_leads: unassignedPendingLeads,
        total_depth: notifPending + unassignedPendingLeads,
      },
      clamav_queue: {
        pending_docs: Number(clamavRow?.pending_docs ?? 0),
        oldest_age_seconds: Number(clamavRow?.oldest_age_seconds ?? 0),
      },
      cache: cacheStats(),
      providers: {
        sms_configured: Boolean(process.env.MSG91_AUTH_KEY),
        smtp_configured: isSmtpConfigured(),
        clamav_configured: Boolean(process.env.CLAMAV_HOST),
      },
    },
    pipeline,
    source: "mysql",
  });
}
