import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { uuidv7 } from "@/lib/db";
import { isSmtpConfigured, sendEmail, sendSms } from "./integrations";

/** Fetch numeric value from platform_settings with safe fallback. */
export async function getNumericSetting(
  pool: Pool | PoolConnection,
  key: string,
  fallback: number
): Promise<number> {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT setting_value FROM platform_settings WHERE setting_key = ? LIMIT 1",
      [key]
    );
    if (rows.length === 0) return fallback;
    const raw = rows[0].setting_value;
    const val = typeof raw === "string" ? Number(JSON.parse(raw)) : Number(raw);
    return Number.isFinite(val) && val > 0 ? val : fallback;
  } catch {
    return fallback;
  }
}

/** Check whether adding a specific area pincode violates tutor_density_caps (§13.4). */
export async function isAreaAtDensityCap(
  pool: Pool | PoolConnection,
  tutorId: string,
  areaId: string
): Promise<{ capped: boolean; detail?: string }> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT dc.subject_id, dc.level_id, dc.pincode, dc.max_tutors,
            (
              SELECT COUNT(DISTINCT tp2.id)
              FROM tutor_profiles tp2
              JOIN users u2 ON u2.id = tp2.user_id
              JOIN tutor_subjects ts2 ON ts2.tutor_id = tp2.id
              JOIN tutor_service_areas tsa2 ON tsa2.tutor_id = tp2.id
              WHERE u2.account_status = 'ACTIVE'
                AND u2.deleted_at IS NULL
                AND tp2.deleted_at IS NULL
                AND tp2.id <> ?
                AND ts2.subject_id = dc.subject_id
                AND ts2.level_id = dc.level_id
                AND tsa2.pincode = dc.pincode
            ) AS active_count
     FROM tutor_subjects ts
     JOIN areas a ON a.id = ?
     JOIN tutor_density_caps dc
       ON dc.subject_id = ts.subject_id
      AND dc.level_id = ts.level_id
      AND dc.pincode = a.pincode
     WHERE ts.tutor_id = ?`,
    [tutorId, areaId, tutorId]
  );

  for (const r of rows) {
    if (Number(r.active_count) >= Number(r.max_tutors)) {
      return {
        capped: true,
        detail: `Density cap reached for pincode ${r.pincode} (${r.active_count}/${r.max_tutors})`,
      };
    }
  }
  return { capped: false };
}

/** Check if any of the tutor's selected (subject, level, service_area pincode) combinations is at cap. */
export async function isTutorAtDensityCap(
  pool: Pool | PoolConnection,
  tutorId: string
): Promise<boolean> {
  const [areas] = await pool.query<RowDataPacket[]>(
    "SELECT area_id FROM tutor_service_areas WHERE tutor_id = ?",
    [tutorId]
  );
  for (const a of areas) {
    const check = await isAreaAtDensityCap(pool, tutorId, a.area_id);
    if (check.capped) return true;
  }
  return false;
}

/** Create an in-app notification record (non-fatal). */
export async function createInAppNotification(
  pool: Pool | PoolConnection,
  params: {
    userId: string;
    type: "LEAD" | "VERIFICATION" | "ALERT" | "SYSTEM";
    title: string;
    body: string;
    payload?: Record<string, unknown>;
  }
): Promise<string | null> {
  try {
    const id = uuidv7();
    await pool.query(
      `INSERT INTO notifications (id, user_id, type, title, body, is_read, payload)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
      [id, params.userId, params.type, params.title, params.body, params.payload ? JSON.stringify(params.payload) : null]
    );
    return id;
  } catch {
    return null;
  }
}

/** Send in-app + SMS (+ optional email) and queue retry on SMS failure (§15.1–§15.2). */
export async function notifyUserWithRetry(
  pool: Pool | PoolConnection,
  params: {
    userId: string;
    mobile?: string | null;
    email?: string | null;
    type: "LEAD" | "VERIFICATION" | "ALERT" | "SYSTEM";
    title: string;
    body: string;
    payload?: Record<string, unknown>;
  }
): Promise<void> {
  const notifId = await createInAppNotification(pool, params);
  if (params.mobile && process.env.MSG91_AUTH_KEY) {
    const smsRes = await sendSms({ mobile: params.mobile, message: params.body });
    if (notifId) {
      await pool
        .query(
          `INSERT INTO notification_deliveries
             (id, notification_id, channel, status, attempt_count, last_attempt_at, delivered_at, next_retry_at)
           VALUES (?, ?, 'SMS', ?, 1, NOW(3), IF(? = 1, NOW(3), NULL), IF(? = 0, DATE_ADD(NOW(3), INTERVAL 30 SECOND), NULL))`,
          [
            uuidv7(),
            notifId,
            smsRes.delivered ? "SENT" : "RETRYING",
            smsRes.delivered ? 1 : 0,
            smsRes.delivered ? 1 : 0,
          ]
        )
        .catch(() => {});
    }
  }
  if (params.email && isSmtpConfigured()) {
    const emailRes = await sendEmail({
      to: params.email,
      subject: params.title,
      text: params.body,
    });
    if (notifId) {
      await pool
        .query(
          `INSERT INTO notification_deliveries
             (id, notification_id, channel, status, attempt_count, last_attempt_at, delivered_at)
           VALUES (?, ?, 'EMAIL', ?, 1, NOW(3), IF(? = 1, NOW(3), NULL))`,
          [uuidv7(), notifId, emailRes.delivered ? "SENT" : "FAILED", emailRes.delivered ? 1 : 0]
        )
        .catch(() => {});
    }
  }
}

/** Notify all active MAIN_ADMIN users via in-app alert. */
export async function notifyMainAdmins(
  pool: Pool | PoolConnection,
  title: string,
  body: string,
  payload?: Record<string, unknown>
): Promise<void> {
  try {
    const [admins] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM users WHERE role = 'MAIN_ADMIN' AND account_status = 'ACTIVE' AND deleted_at IS NULL"
    );
    for (const a of admins) {
      await createInAppNotification(pool, { userId: a.id, type: "ALERT", title, body, payload });
    }
  } catch {
    // non-fatal
  }
}
