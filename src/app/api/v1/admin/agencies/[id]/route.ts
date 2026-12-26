import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getSiteUrl } from "@/lib/env";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  sha256Hex,
  writeAuditLog,
} from "@/lib/server/auth";
import { cacheInvalidatePrefix } from "@/lib/server/cache";
import { notifyUserWithRetry } from "@/lib/server/governance";

/** POST /api/v1/admin/agencies/[id] — Regenerate 48-hour setup link (§13.8 Step 2). */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ agency_id: id, setup_link_regenerated: true });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ap.id, ap.user_id, ap.agency_name, u.mobile, u.email, u.account_status
     FROM agency_profiles ap JOIN users u ON u.id = ap.user_id
     WHERE ap.id = ? AND ap.deleted_at IS NULL LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("NOT_FOUND", "Agency not found.", 404);
  if (rows[0].account_status !== "PENDING") {
    return apiError("CONFLICT", "Onboarding link can only be regenerated for PENDING agencies.", 409);
  }

  const rawToken = crypto.randomBytes(24).toString("base64url");
  await pool.query(
    "UPDATE agency_profiles SET setup_token_hash = ?, setup_expires_at = DATE_ADD(NOW(3), INTERVAL 48 HOUR) WHERE id = ?",
    [sha256Hex(rawToken), id]
  );

  const baseUrl = getSiteUrl();
  const setupUrl = `${baseUrl}/agency/onboarding?token=${encodeURIComponent(rawToken)}`;
  // Never persist plaintext onboarding tokens in notifications.body.
  await notifyUserWithRetry(pool, {
    userId: rows[0].user_id,
    mobile: rows[0].mobile,
    email: rows[0].email,
    type: "SYSTEM",
    title: "New Agency Onboarding Link Issued",
    body: `Your previous link for "${rows[0].agency_name}" was invalidated. Use the new 48-hour setup link sent to your registered email or mobile.`,
  });
  const { detectEnvAvailability } = await import("@/lib/server/config-service");
  const { sendEmail, sendSms } = await import("@/lib/server/integrations");
  const envAvail = detectEnvAvailability();
  if (rows[0].email && envAvail.emailSmtp) {
    await sendEmail({
      to: String(rows[0].email),
      subject: "New GuruKhojo Agency Onboarding Link (48h)",
      text: `Your previous onboarding link was invalidated. Complete setup for "${rows[0].agency_name}" within 48 hours:\n${setupUrl}`,
    });
  } else if (rows[0].mobile && envAvail.smsMsg91) {
    await sendSms({
      mobile: String(rows[0].mobile),
      message: `GuruKhojo: New 48h setup link for ${rows[0].agency_name}: ${setupUrl}`,
      templateId: process.env.MSG91_TEMPLATE_ID_SYSTEM,
    });
  }

  await writeAuditLog({
    actorId: auth.user.sub,
    action: "AGENCY_SETUP_LINK_REGENERATED",
    entityType: "agency_profiles",
    entityId: id,
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ agency_id: id, setup_link_regenerated: true });
}

/**
 * DELETE /api/v1/admin/agencies/[id] — Agency Deletion Rules (§16.3):
 *  - Soft-deletes agency & user account
 *  - Reclassifies all affiliated tutors to Platform Tutors (agency_id = NULL)
 *  - Moves open agency-routed leads back to Main Admin queue
 */
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ agency_id: id, deleted: true, reclassified_tutors: 0 });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id, user_id, agency_name FROM agency_profiles WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
      [id]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Agency not found.", 404);
    }
    const userId = rows[0].user_id;
    const [[leadHist]] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total_leads_processed,
              COALESCE(SUM(IF(status = 'CONVERTED', 1, 0)), 0) AS converted_leads
       FROM leads WHERE assigned_to_agency_id = ?`,
      [id]
    );

    const [tutorsRes] = await conn.query<import("mysql2/promise").ResultSetHeader>(
      "UPDATE tutor_profiles SET agency_id = NULL WHERE agency_id = ?",
      [id]
    );
    const [leadsRes] = await conn.query<import("mysql2/promise").ResultSetHeader>(
      "UPDATE leads SET assigned_to_agency_id = NULL, agency_routed_at = NULL WHERE assigned_to_agency_id = ? AND status IN ('UNASSIGNED','ASSIGNED')",
      [id]
    );
    await conn.query("UPDATE agency_profiles SET deleted_at = NOW(3) WHERE id = ?", [id]);
    await conn.query("UPDATE users SET account_status = 'DELETED', deleted_at = NOW(3) WHERE id = ?", [userId]);
    await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [userId]);
    // Also revoke & suspend agency-scoped STAFF accounts so deleted agencies leave zero active operators.
    const [agencyStaff] = await conn.query<RowDataPacket[]>(
      "SELECT DISTINCT user_id FROM staff_permissions WHERE module_key = ?",
      [`AGENCY:${id}`]
    );
    if (agencyStaff.length > 0) {
      const staffIds = agencyStaff.map((s) => String(s.user_id));
      await conn.query("UPDATE users SET account_status = 'SUSPENDED' WHERE id IN (?) AND role = 'STAFF' AND deleted_at IS NULL", [staffIds]);
      await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id IN (?) AND revoked_at IS NULL", [staffIds]);
      await conn.query("DELETE FROM staff_permissions WHERE module_key = ?", [`AGENCY:${id}`]);
    }
    await conn.commit();
    cacheInvalidatePrefix("search:tutors:");

    await writeAuditLog({
      actorId: auth.user.sub,
      action: "AGENCY_DELETED_TUTORS_RECLASSIFIED",
      entityType: "agency_profiles",
      entityId: id,
      oldValue: {
        agency_name: String(rows[0].agency_name || ""),
        tutors_onboarded: tutorsRes.affectedRows,
        total_leads_processed: Number(leadHist?.total_leads_processed ?? 0),
        converted_leads: Number(leadHist?.converted_leads ?? 0),
      },
      newValue: {
        reclassified_tutors: tutorsRes.affectedRows,
        escalated_leads: leadsRes.affectedRows,
      },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({
      agency_id: id,
      deleted: true,
      reclassified_tutors: tutorsRes.affectedRows,
      escalated_leads: leadsRes.affectedRows,
    });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:AGENCY_DELETE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to delete agency.", 500);
  } finally {
    conn.release();
  }
}
