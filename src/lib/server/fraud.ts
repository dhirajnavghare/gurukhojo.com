import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { getRuntimeConfig } from "@/lib/server/config-service";

export interface FraudCheckResult {
  flagged: boolean;
  blocked: boolean;
  reason?: string;
}

/** Upsert an abuse_flags record cleanly on (entity_type, entity_value) (§18.6). */
export async function recordAbuseFlag(params: {
  entityType: "mobile" | "ip_address" | "tutor_account";
  entityValue: string;
  reason: string;
  block?: boolean;
  blockWindowHours?: number;
  conn?: PoolConnection;
}): Promise<void> {
  const target = params.conn ?? getMysqlPool();
  if (!target) return;
  const windowHours =
    params.blockWindowHours ?? (params.entityType === "mobile" ? 1 : 24);
  try {
    const entityId = uuidv7();
    await target.query(
      `INSERT INTO abuse_flags (id, entity_type, entity_id, entity_value, reason, flag_count, is_blocked, blocked_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, IF(? = 1, NOW(3), NULL))
       ON DUPLICATE KEY UPDATE
         flag_count = flag_count + 1,
         reason = VALUES(reason),
         is_blocked = GREATEST(is_blocked, VALUES(is_blocked)),
         blocked_at = IF(
           VALUES(is_blocked) = 1 AND (blocked_at IS NULL OR blocked_at < DATE_SUB(NOW(3), INTERVAL ? HOUR)),
           NOW(3),
           blocked_at
         )`,
      [
        entityId,
        params.entityType,
        entityId,
        params.entityValue,
        params.reason,
        params.block ? 1 : 0,
        params.block ? 1 : 0,
        windowHours,
      ]
    );
  } catch {
    // Non-fatal: never break main request flow if abuse flag upsert fails
  }
}

/** Rule 1: Same mobile or email submitting leads across 5+ distinct subjects in 24h (§18.6). */
export async function checkLeadFraud(
  conn: PoolConnection,
  contactValue: string,
  channel: "SMS" | "EMAIL" = "SMS"
): Promise<FraudCheckResult> {
  const column = channel === "EMAIL" ? "contact_email" : "contact_mobile";
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT COUNT(DISTINCT subject_id) AS subj_cnt
     FROM student_requirements
     WHERE ${column} = ? AND created_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
    [contactValue]
  );
  if (Number(rows[0]?.subj_cnt ?? 0) >= 5) {
    await recordAbuseFlag({
      conn,
      entityType: "mobile",
      entityValue: contactValue,
      reason: "MULTI_SUBJECT_SURGE_24H",
    });
    return { flagged: true, blocked: false, reason: "MULTI_SUBJECT_SURGE_24H" };
  }
  return { flagged: false, blocked: false };
}

/** Rule 2: Same IP used for 3+ distinct tutor self-registrations in 24h (§18.6). */
export async function checkTutorRegistrationIpFraud(
  ip: string | null
): Promise<FraudCheckResult> {
  if (!ip) return { flagged: false, blocked: false };
  const pool = getMysqlPool();
  if (!pool) return { flagged: false, blocked: false };

  const [blocked] = await pool.query<RowDataPacket[]>(
    `SELECT id FROM abuse_flags
     WHERE entity_type = 'ip_address' AND entity_value = ?
       AND is_blocked = 1 AND blocked_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)
     LIMIT 1`,
    [ip]
  );
  if (blocked.length > 0) {
    return { flagged: true, blocked: true, reason: "TUTOR_IP_REGISTRATION_BLOCKED" };
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(DISTINCT entity_id) AS cnt FROM audit_logs
     WHERE action = 'AUTH_REGISTERED' AND ip_address = ?
       AND JSON_UNQUOTE(JSON_EXTRACT(new_value, '$.purpose')) = 'REGISTRATION'
       AND created_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
    [ip]
  );
  if (Number(rows[0]?.cnt ?? 0) >= 3) {
    await recordAbuseFlag({
      entityType: "ip_address",
      entityValue: ip,
      reason: "TUTOR_MULTI_SIGNUP_IP_24H",
      block: true,
    });
    return { flagged: true, blocked: true, reason: "TUTOR_MULTI_SIGNUP_IP_24H" };
  }
  return { flagged: false, blocked: false };
}

/** Rule 3: Tutor rejected 3+ times requires manual Admin override (§18.6). */
export async function checkTutorRejectionLock(tutorId: string): Promise<FraudCheckResult> {
  const pool = getMysqlPool();
  if (!pool) return { flagged: false, blocked: false };
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM audit_logs
     WHERE entity_type = 'tutor_profiles' AND entity_id = ? AND action = 'TUTOR_REJECT'`,
    [tutorId]
  );
  if (Number(rows[0]?.cnt ?? 0) >= 3) {
    await recordAbuseFlag({
      entityType: "tutor_account",
      entityValue: tutorId,
      reason: "REPEATED_VERIFICATION_REJECTION",
      block: true,
    });
    return { flagged: true, blocked: true, reason: "REPEATED_VERIFICATION_REJECTION" };
  }
  return { flagged: false, blocked: false };
}

/** Rule 4: 3+ OTP records hitting max failed attempts within 1 hour -> 1h block (§16.7, §18.6). */
export async function checkOtpFailureStreak(destination: string): Promise<FraudCheckResult> {
  const pool = getMysqlPool();
  if (!pool) return { flagged: false, blocked: false };
  const runtime = await getRuntimeConfig();
  const maxAttempts = runtime.capabilities.otpMaxAttempts;
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM otp_verifications
     WHERE (destination = ? OR (destination IS NULL AND mobile = ?))
       AND attempt_count >= ?
       AND created_at >= DATE_SUB(NOW(3), INTERVAL 1 HOUR)`,
    [destination, destination, maxAttempts]
  );
  if (Number(rows[0]?.cnt ?? 0) >= 3) {
    await recordAbuseFlag({
      entityType: "mobile",
      entityValue: destination,
      reason: "OTP_BRUTE_FORCE_STREAK",
      block: true,
    });
    return { flagged: true, blocked: true, reason: "OTP_BRUTE_FORCE_STREAK" };
  }
  return { flagged: false, blocked: false };
}

/** Check if a mobile/email destination is currently temporarily blocked in abuse_flags (1h window for OTP streak). */
export async function isMobileAbuseBlocked(destination: string): Promise<boolean> {
  const pool = getMysqlPool();
  if (!pool) return false;
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id FROM abuse_flags
     WHERE entity_type = 'mobile' AND entity_value = ?
       AND is_blocked = 1 AND blocked_at >= DATE_SUB(NOW(3), INTERVAL 1 HOUR)
     LIMIT 1`,
    [destination]
  );
  return rows.length > 0;
}
