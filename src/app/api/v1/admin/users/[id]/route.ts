import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  hmacKeyedHash,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { cacheInvalidatePrefix } from "@/lib/server/cache";
import { isTutorAtDensityCap, notifyMainAdmins, notifyUserWithRetry } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";
import { deletePrivateObject } from "@/lib/server/storage";

/**
 * PATCH /api/v1/admin/users/[id]
 * Main Admin suspend / reinstate for AGENCY_ADMIN, STAFF, TUTOR, or STUDENT.
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { id: targetUserId } = await context.params;
  if (targetUserId === auth.user.sub) {
    return apiError("VALIDATION_ERROR", "Main Admin cannot suspend their own active account.", 400);
  }

  const { action, reason } = (await req.json().catch(() => ({}))) as {
    action?: "SUSPEND" | "REINSTATE";
    reason?: unknown;
  };
  if (action !== "SUSPEND" && action !== "REINSTATE") {
    return apiError("VALIDATION_ERROR", "action must be SUSPEND or REINSTATE.", 400);
  }
  const cleanReason =
    typeof reason === "string" && reason.trim()
      ? redactAadhaarDigits(reason.trim()).slice(0, 500)
      : null;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({
      user_id: targetUserId,
      account_status: action === "SUSPEND" ? "SUSPENDED" : "ACTIVE",
    });
  }

  const [uRows] = await pool.query<RowDataPacket[]>(
    "SELECT id, role, mobile, email, account_status FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [targetUserId]
  );
  if (uRows.length === 0) {
    return apiError("NOT_FOUND", "Account not found.", 404);
  }
  const u = uRows[0];
  if (u.role === "MAIN_ADMIN") {
    return apiError("FORBIDDEN", "Cannot modify another MAIN_ADMIN account via this endpoint.", 403);
  }

  let nextStatus = "SUSPENDED";
  if (action === "REINSTATE") {
    if (String(u.account_status) !== "SUSPENDED") {
      return apiError("CONFLICT", "Only SUSPENDED accounts can be reinstated.", 409);
    }
    if (u.role === "TUTOR") {
      const [tpRows] = await pool.query<RowDataPacket[]>(
        "SELECT id, is_verified, profile_completeness FROM tutor_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
        [targetUserId]
      );
      if (tpRows.length > 0 && Boolean(tpRows[0].is_verified)) {
        const capped = await isTutorAtDensityCap(pool, String(tpRows[0].id));
        nextStatus = capped ? "WAITLIST" : "ACTIVE";
      } else {
        nextStatus = Number(tpRows[0]?.profile_completeness ?? 0) >= 100 ? "UNDER_REVIEW" : "PENDING";
      }
    } else {
      nextStatus = "ACTIVE";
    }
  }
  await pool.query("UPDATE users SET account_status = ? WHERE id = ?", [nextStatus, targetUserId]);
  if (action === "SUSPEND") {
    await pool.query(
      "UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL",
      [targetUserId]
    );
  }
  if (u.role === "TUTOR") {
    cacheInvalidatePrefix("search:tutors:");
  }

  await writeAuditLog({
    actorId: auth.user.sub,
    action: `ADMIN_${action}_${String(u.role)}`,
    entityType: "users",
    entityId: targetUserId,
    oldValue: { account_status: u.account_status },
    newValue: { account_status: nextStatus, reason: cleanReason },
    ipAddress: getClientIp(req),
  });

  if (u.mobile || u.email) {
    await notifyUserWithRetry(pool, {
      userId: targetUserId,
      mobile: u.mobile || undefined,
      email: u.email || undefined,
      type: "ALERT",
      title: action === "SUSPEND" ? "Account Suspended" : "Account Reinstated",
      body:
        action === "SUSPEND"
          ? `Your GuruKhojo account has been suspended${cleanReason ? `: ${cleanReason}` : ""}.`
          : `Your GuruKhojo account has been reinstated (status: ${nextStatus}).`,
    });
  }

  return NextResponse.json({
    user_id: targetUserId,
    role: String(u.role),
    account_status: nextStatus,
  });
}

/**
 * DELETE /api/v1/admin/users/[id]
 * Main Admin permanent account removal for AGENCY_ADMIN, STAFF, TUTOR, or STUDENT.
 * Requires header `X-Confirm-Permanent-Delete: YES` to prevent accidental deletion.
 * Performs irreversible PII erasure, removes private doc objects, revokes all sessions,
 * reclassifies agency tutors / open leads, and preserves immutable audit_logs & consent_logs.
 */
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  if (req.headers.get("x-confirm-permanent-delete") !== "YES") {
    return apiError(
      "VALIDATION_ERROR",
      "Missing required confirmation header: X-Confirm-Permanent-Delete: YES",
      400
    );
  }

  const { id: targetUserId } = await context.params;
  if (targetUserId === auth.user.sub) {
    return apiError("VALIDATION_ERROR", "Main Admin cannot delete their own active account.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ user_id: targetUserId, deleted: true, source: "demo" });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [uRows] = await conn.query<RowDataPacket[]>(
      "SELECT id, role, mobile, email FROM users WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
      [targetUserId]
    );
    if (uRows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Account not found or already deleted.", 404);
    }

    const u = uRows[0];
    if (u.role === "MAIN_ADMIN") {
      await conn.rollback();
      return apiError("FORBIDDEN", "Cannot delete another MAIN_ADMIN account via this endpoint.", 403);
    }

    const identifierHashPrefix = hmacKeyedHash(String(u.mobile || u.email || u.id)).slice(0, 12);
    let deletedDocs = 0;
    const keysToDelete: string[] = [];
    let deletedTutorId: string | null = null;
    let shouldInvalidateSearch = false;
    let reclassifiedTutors = 0;
    let escalatedLeads = 0;

    await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [u.id]);
    await conn.query("DELETE FROM password_reset_tokens WHERE user_id = ?", [u.id]);

    if (u.role === "TUTOR") {
      const [tpRows] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM tutor_profiles WHERE user_id = ? LIMIT 1",
        [u.id]
      );
      if (tpRows.length > 0) {
        const tutorId = String(tpRows[0].id);
        const [docs] = await conn.query<RowDataPacket[]>(
          "SELECT s3_key FROM tutor_documents WHERE tutor_id = ?",
          [tutorId]
        );
        for (const doc of docs) {
          keysToDelete.push(String(doc.s3_key));
          deletedDocs += 1;
        }
        await conn.query("DELETE FROM tutor_documents WHERE tutor_id = ?", [tutorId]);
        await conn.query("DELETE FROM tutor_subjects WHERE tutor_id = ?", [tutorId]);
        await conn.query("DELETE FROM tutor_service_areas WHERE tutor_id = ?", [tutorId]);
        await conn.query("DELETE FROM tutor_busy_slots WHERE tutor_id = ?", [tutorId]);
        await conn.query(
          `UPDATE tutor_profiles
           SET bio = NULL, photo_s3_key = NULL, years_experience = NULL,
               stream = NULL, is_verified = 0, agency_id = NULL, deleted_at = NOW(3)
           WHERE id = ?`,
          [tutorId]
        );
        shouldInvalidateSearch = true;
        deletedTutorId = tutorId;
      }
    } else if (u.role === "STUDENT") {
      await conn.query(
        `UPDATE student_requirements
         SET contact_name = 'REDACTED',
             contact_mobile = IF(contact_mobile IS NULL, NULL, 'REDACTED'),
             contact_email = IF(contact_email IS NULL, NULL, 'REDACTED'),
             latitude = NULL,
             longitude = NULL,
             pincode = NULL,
             preferred_timing = NULL
         WHERE user_id = ?`,
        [u.id]
      );
      await conn.query("UPDATE student_profiles SET full_name = NULL, area_id = NULL WHERE user_id = ?", [u.id]);
    } else if (u.role === "AGENCY_ADMIN") {
      const [agRows] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM agency_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
        [u.id]
      );
      if (agRows.length > 0) {
        const agencyId = String(agRows[0].id);
        const [tr] = await conn.query<ResultSetHeader>(
          "UPDATE tutor_profiles SET agency_id = NULL WHERE agency_id = ?",
          [agencyId]
        );
        reclassifiedTutors = tr.affectedRows;
        const [lr] = await conn.query<ResultSetHeader>(
          "UPDATE leads SET assigned_to_agency_id = NULL, agency_routed_at = NULL WHERE assigned_to_agency_id = ? AND status IN ('UNASSIGNED','ASSIGNED')",
          [agencyId]
        );
        escalatedLeads = lr.affectedRows;
        await conn.query(
          `UPDATE agency_profiles
           SET agency_name = CONCAT('DELETED_', id),
               contact_person = 'REDACTED', address = NULL, gst_number = NULL,
               setup_token_hash = NULL, setup_expires_at = NULL, deleted_at = NOW(3)
           WHERE id = ?`,
          [agencyId]
        );
        const [agStaff] = await conn.query<RowDataPacket[]>(
          "SELECT DISTINCT user_id FROM staff_permissions WHERE module_key = ?",
          [`AGENCY:${agencyId}`]
        );
        if (agStaff.length > 0) {
          const staffIds = agStaff.map((s) => String(s.user_id));
          await conn.query("UPDATE users SET account_status = 'SUSPENDED' WHERE id IN (?) AND role = 'STAFF' AND deleted_at IS NULL", [staffIds]);
          await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id IN (?) AND revoked_at IS NULL", [staffIds]);
          await conn.query("DELETE FROM staff_permissions WHERE module_key = ?", [`AGENCY:${agencyId}`]);
        }
      }
    } else if (u.role === "STAFF") {
      await conn.query("DELETE FROM staff_permissions WHERE user_id = ?", [u.id]);
    }

    const delIds = [u.mobile, u.email].filter((v): v is string => Boolean(v));
    if (delIds.length > 0) {
      await conn.query(
        "DELETE FROM otp_verifications WHERE destination IN (?) OR mobile IN (?)",
        [delIds, delIds]
      );
    }
    await conn.query("DELETE FROM notifications WHERE user_id = ?", [u.id]);
    await conn.query(
      `UPDATE users
       SET full_name = NULL, email = NULL, mobile = NULL, password_hash = NULL,
           password_updated_at = NULL, account_status = 'DELETED', deleted_at = NOW(3)
       WHERE id = ?`,
      [u.id]
    );
    await conn.commit();

    // Perform irreversible storage deletions, cache invalidation, and notifications only after commit
    let failedDocDeletions = 0;
    for (const s3Key of keysToDelete) {
      const ok = await deletePrivateObject(s3Key);
      if (!ok) failedDocDeletions += 1;
    }
    if (failedDocDeletions > 0) {
      console.error(`[ADMIN:USER_DELETE_ORPHAN_DOCS] ${failedDocDeletions} document object(s) failed to delete for user ${targetUserId}.`);
    }
    if (shouldInvalidateSearch) {
      cacheInvalidatePrefix("search:tutors:");
    }
    if (deletedTutorId) {
      await notifyMainAdmins(
        pool,
        "Tutor Account Permanently Deleted",
        `Tutor ${deletedTutorId} was permanently deleted by Main Admin. Check any open assigned leads.`
      );
    }

    await writeAuditLog({
      actorId: auth.user.sub,
      action: `ADMIN_DELETED_${String(u.role)}`,
      entityType: "users",
      entityId: String(u.id),
      newValue: {
        identifier_hash_prefix: identifierHashPrefix,
        deleted_docs: deletedDocs,
        reclassified_tutors: reclassifiedTutors,
        escalated_leads: escalatedLeads,
      },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      user_id: String(u.id),
      role: String(u.role),
      deleted: true,
      deleted_docs: deletedDocs,
      reclassified_tutors: reclassifiedTutors,
      escalated_leads: escalatedLeads,
    });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:USER_DELETE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to delete account.", 500);
  } finally {
    conn.release();
  }
}
