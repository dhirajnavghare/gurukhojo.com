import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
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
import { notifyMainAdmins } from "@/lib/server/governance";
import { deletePrivateObject } from "@/lib/server/storage";

/**
 * POST /api/v1/admin/privacy-requests/[id]/resolve
 * Executes the Legal Data Deletion Workflow (§18.7) for Student/Tutor erasure requests
 * or marks ACCESS / GRIEVANCE requests resolved.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const { status = "COMPLETED" } = (await req.json().catch(() => ({}))) as {
    status?: "IN_PROGRESS" | "COMPLETED" | "REJECTED";
  };
  if (status !== "IN_PROGRESS" && status !== "COMPLETED" && status !== "REJECTED") {
    return apiError("VALIDATION_ERROR", "status must be IN_PROGRESS, COMPLETED, or REJECTED.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id, status, erased: false });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [reqRows] = await conn.query<RowDataPacket[]>(
      "SELECT id, user_id, request_type, status FROM privacy_requests WHERE id = ? FOR UPDATE",
      [id]
    );
    if (reqRows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Privacy request not found.", 404);
    }
    const pr = reqRows[0];
    if (pr.status === "COMPLETED" || pr.status === "REJECTED") {
      await conn.rollback();
      return apiError("CONFLICT", `Privacy request is already ${pr.status}.`, 409);
    }
    let deletedDocs = 0;
    const keysToDelete: string[] = [];
    let erasedTutorId: string | null = null;
    let shouldInvalidateSearch = false;
    let auditPayload: { userId: string; role: string; mobileHashPrefix: string } | null = null;

    if (status === "COMPLETED" && pr.request_type === "ERASURE" && pr.user_id) {
      const [uRows] = await conn.query<RowDataPacket[]>(
        "SELECT id, role, mobile, email FROM users WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
        [pr.user_id]
      );
      if (uRows.length > 0) {
        const u = uRows[0];
        if (u.role === "MAIN_ADMIN") {
          await conn.rollback();
          return apiError("FORBIDDEN", "Main Admin accounts cannot be erased through privacy requests.", 403);
        }
        const mobileHash = hmacKeyedHash(String(u.mobile || u.email || u.id));

        // Revoke all sessions and password reset tokens immediately
        await conn.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [u.id]);
        await conn.query("DELETE FROM password_reset_tokens WHERE user_id = ?", [u.id]);

        if (u.role === "TUTOR") {
          const [tpRows] = await conn.query<RowDataPacket[]>(
            "SELECT id, agency_id FROM tutor_profiles WHERE user_id = ? LIMIT 1",
            [u.id]
          );
          if (tpRows.length > 0) {
            const tutorId = tpRows[0].id;
            const [docs] = await conn.query<RowDataPacket[]>(
              "SELECT id, s3_key FROM tutor_documents WHERE tutor_id = ?",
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
            erasedTutorId = String(tutorId);
          }
          shouldInvalidateSearch = true;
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
            await conn.query("UPDATE tutor_profiles SET agency_id = NULL WHERE agency_id = ?", [agencyId]);
            await conn.query(
              "UPDATE leads SET assigned_to_agency_id = NULL, agency_routed_at = NULL WHERE assigned_to_agency_id = ? AND status IN ('UNASSIGNED','ASSIGNED')",
              [agencyId]
            );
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
           SET full_name = NULL, email = NULL, mobile = NULL,
               password_hash = NULL, password_updated_at = NULL,
               account_status = 'DELETED', deleted_at = NOW(3)
           WHERE id = ?`,
          [u.id]
        );
        auditPayload = {
          userId: String(u.id),
          role: String(u.role),
          mobileHashPrefix: mobileHash.slice(0, 12),
        };
      }
    }

    await conn.query("UPDATE privacy_requests SET status = ? WHERE id = ?", [status, id]);
    await conn.commit();

    // Perform irreversible storage deletions, cache invalidation, audit log, and notifications strictly after commit
    let failedDocDeletions = 0;
    for (const s3Key of keysToDelete) {
      const ok = await deletePrivateObject(s3Key);
      if (!ok) failedDocDeletions += 1;
    }
    if (failedDocDeletions > 0) {
      console.error(`[PRIVACY:ERASURE_ORPHAN_DOCS] ${failedDocDeletions} document object(s) failed to delete for request ${id}.`);
    }
    if (shouldInvalidateSearch) {
      cacheInvalidatePrefix("search:tutors:");
    }
    if (auditPayload) {
      await writeAuditLog({
        actorId: auth.user.sub,
        action: `${auditPayload.role}_PII_DELETED`,
        entityType: "users",
        entityId: auditPayload.userId,
        newValue: {
          privacy_request_id: id,
          mobile_hash_prefix: auditPayload.mobileHashPrefix,
          deleted_docs: deletedDocs,
        },
        ipAddress: getClientIp(req),
      });
    }
    if (erasedTutorId) {
      await notifyMainAdmins(
        pool,
        "Tutor Erased — Check Open Leads",
        `Tutor ${erasedTutorId} was erased per DPDP request ${id}. Reassign any accepted leads manually.`
      );
    }

    return NextResponse.json({ id, status, request_type: pr.request_type, deleted_docs: deletedDocs });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:PRIVACY_RESOLVE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to resolve privacy request.", 500);
  } finally {
    conn.release();
  }
}
