import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { cacheInvalidatePrefix } from "@/lib/server/cache";
import { isAreaAtDensityCap, notifyUserWithRetry, recomputeTutorCompleteness } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";

/**
 * POST /api/v1/admin/update-requests/[id]/approve — Approve/reject locked-field or subject-addition request (§8.4, §18.5.3).
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const { decision = "APPROVE", kind = "profile", review_note, level_id: bodyLevelId } = (await req
    .json()
    .catch(() => ({}))) as {
    decision?: "APPROVE" | "REJECT";
    kind?: "profile" | "subject";
    review_note?: string;
    level_id?: string;
  };
  if (decision !== "APPROVE" && decision !== "REJECT") {
    return apiError("VALIDATION_ERROR", "decision must be APPROVE or REJECT.", 400);
  }
  if (kind !== "profile" && kind !== "subject") {
    return apiError("VALIDATION_ERROR", "kind must be profile or subject.", 400);
  }

  const cleanReviewNote =
    typeof review_note === "string" && review_note.trim()
      ? redactAadhaarDigits(review_note.trim()).slice(0, 500)
      : null;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id, kind, status: decision === "APPROVE" ? "APPROVED" : "REJECTED" });
  }

  const nextStatus = decision === "APPROVE" ? "APPROVED" : "REJECTED";
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    if (kind === "subject") {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT sar.*, tp.user_id, u.mobile, u.email
         FROM subject_addition_requests sar
         JOIN tutor_profiles tp ON tp.id = sar.tutor_id
         JOIN users u ON u.id = tp.user_id
         WHERE sar.id = ? FOR UPDATE`,
        [id]
      );
      if (rows.length === 0) {
        await conn.rollback();
        return apiError("NOT_FOUND", "Subject addition request not found.", 404);
      }
      const reqRow = rows[0];
      if (reqRow.status !== "PENDING") {
        await conn.rollback();
        return apiError("CONFLICT", "Request already processed.", 409);
      }
      if (decision === "APPROVE") {
        const overrideLevelId =
          typeof bodyLevelId === "string" && bodyLevelId.trim() ? bodyLevelId.trim() : null;
        const targetLevelId = reqRow.level_id ? String(reqRow.level_id) : overrideLevelId;
        if (!targetLevelId) {
          await conn.rollback();
          return apiError("VALIDATION_ERROR", "Subject addition request requires a target level_id before approval.", 400);
        }
        const [lvExists] = await conn.query<RowDataPacket[]>(
          "SELECT id FROM levels WHERE id = ? AND deleted_at IS NULL LIMIT 1",
          [targetLevelId]
        );
        if (lvExists.length === 0) {
          await conn.rollback();
          return apiError("VALIDATION_ERROR", "Referenced level_id no longer exists.", 400);
        }
        try {
          await conn.query("INSERT INTO subjects (id, level_id, name) VALUES (?, ?, ?)", [
            uuidv7(),
            targetLevelId,
            reqRow.requested_name,
          ]);
        } catch (err) {
          await conn.rollback();
          if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
            return apiError("CONFLICT", `Subject "${reqRow.requested_name}" already exists under this level.`, 409);
          }
          throw err;
        }
        if (!reqRow.level_id && overrideLevelId) {
          await conn.query(
            "UPDATE subject_addition_requests SET level_id = ? WHERE id = ?",
            [overrideLevelId, id]
          );
        }
        cacheInvalidatePrefix("search:");
      }
      await conn.query(
        "UPDATE subject_addition_requests SET status = ?, reviewed_by = ? WHERE id = ?",
        [nextStatus, auth.user.sub, id]
      );
      await conn.commit();
      await writeAuditLog({
        actorId: auth.user.sub,
        action: `SUBJECT_REQUEST_${nextStatus}`,
        entityType: "subject_addition_requests",
        entityId: id,
        ipAddress: getClientIp(req),
      });
      await notifyUserWithRetry(pool, {
        userId: reqRow.user_id,
        mobile: reqRow.mobile,
        email: reqRow.email,
        type: "VERIFICATION",
        title: `Subject Request ${nextStatus}`,
        body: `Your request to add "${reqRow.requested_name}" was ${nextStatus.toLowerCase()}.`,
      });
      return NextResponse.json({ id, kind, status: nextStatus });
    }

    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT pcr.*, tp.user_id, u.mobile, u.email
       FROM profile_change_requests pcr
       JOIN tutor_profiles tp ON tp.id = pcr.tutor_id
       JOIN users u ON u.id = tp.user_id
       WHERE pcr.id = ? FOR UPDATE`,
      [id]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Profile change request not found.", 404);
    }
    const reqRow = rows[0];
    if (reqRow.status !== "PENDING") {
      await conn.rollback();
      return apiError("CONFLICT", "Request already processed.", 409);
    }

    if (decision === "APPROVE") {
      let parsedVal: unknown;
      try {
        parsedVal =
          typeof reqRow.new_value === "string" ? JSON.parse(reqRow.new_value) : reqRow.new_value;
      } catch {
        await conn.rollback();
        return apiError("VALIDATION_ERROR", "Stored update request value is not valid JSON.", 400);
      }
      if (reqRow.field_name === "stream") {
        if (typeof parsedVal !== "string") {
          await conn.rollback();
          return apiError("VALIDATION_ERROR", "Stream value must be a non-empty string (1–50 characters).", 400);
        }
        const cleanStream = parsedVal.trim();
        if (!cleanStream || cleanStream.length > 50) {
          await conn.rollback();
          return apiError("VALIDATION_ERROR", "Stream value must be 1–50 characters.", 400);
        }
        await conn.query("UPDATE tutor_profiles SET stream = ? WHERE id = ?", [
          cleanStream,
          reqRow.tutor_id,
        ]);
        await recomputeTutorCompleteness(conn, reqRow.tutor_id);
      } else if (reqRow.field_name === "subjects" || reqRow.field_name === "classes") {
        if (!Array.isArray(parsedVal) || parsedVal.length === 0) {
          await conn.rollback();
          return apiError(
            "VALIDATION_ERROR",
            `Cannot auto-apply free-text ${reqRow.field_name} request. Update the tutor's catalog mapping directly or reject with a note.`,
            400
          );
        }
        const seen = new Set<string>();
        const validPairs: Array<{ subject_id: string; level_id: string }> = [];
        for (const pair of parsedVal) {
          const subjectId = typeof pair?.subject_id === "string" ? pair.subject_id.trim() : "";
          const levelId = typeof pair?.level_id === "string" ? pair.level_id.trim() : "";
          if (!subjectId || !levelId) {
            await conn.rollback();
            return apiError("VALIDATION_ERROR", "Each subject entry requires valid subject_id and level_id.", 400);
          }
          const key = `${subjectId}|${levelId}`;
          if (!seen.has(key)) {
            seen.add(key);
            validPairs.push({ subject_id: subjectId, level_id: levelId });
          }
        }
        if (validPairs.length > 20) {
          await conn.rollback();
          return apiError("SUBJECT_LIMIT_REACHED", "Max 20 subjects allowed.", 422);
        }
        for (const pair of validPairs) {
          const [exists] = await conn.query<RowDataPacket[]>(
            "SELECT id FROM subjects WHERE id = ? AND level_id = ? AND deleted_at IS NULL LIMIT 1",
            [pair.subject_id, pair.level_id]
          );
          if (exists.length === 0) {
            await conn.rollback();
            return apiError("VALIDATION_ERROR", `Invalid subject/level pair: ${pair.subject_id}.`, 400);
          }
        }
        await conn.query("DELETE FROM tutor_subjects WHERE tutor_id = ?", [reqRow.tutor_id]);
        for (const pair of validPairs) {
          await conn.query(
            "INSERT INTO tutor_subjects (id, tutor_id, subject_id, level_id) VALUES (?, ?, ?, ?)",
            [uuidv7(), reqRow.tutor_id, pair.subject_id, pair.level_id]
          );
        }
        // Check density caps against newly applied subjects and tutor's existing service areas.
        const [tAreas] = await conn.query<RowDataPacket[]>(
          "SELECT area_id FROM tutor_service_areas WHERE tutor_id = ?",
          [reqRow.tutor_id]
        );
        for (const a of tAreas) {
          const cap = await isAreaAtDensityCap(conn, reqRow.tutor_id, String(a.area_id));
          if (cap.capped) {
            await conn.rollback();
            return apiError("SERVICE_AREA_CAP_REACHED", cap.detail || "Density cap reached for updated subjects.", 422);
          }
        }
        await recomputeTutorCompleteness(conn, reqRow.tutor_id);
      }
      cacheInvalidatePrefix("search:tutors:");
    }

    await conn.query(
      "UPDATE profile_change_requests SET status = ?, reviewed_by = ?, reviewed_at = NOW(3), review_note = ? WHERE id = ?",
      [nextStatus, auth.user.sub, cleanReviewNote, id]
    );
    await conn.commit();

    await writeAuditLog({
      actorId: auth.user.sub,
      action: `UPDATE_REQUEST_${nextStatus}`,
      entityType: "profile_change_requests",
      entityId: id,
      newValue: { field_name: reqRow.field_name, review_note: cleanReviewNote },
      ipAddress: getClientIp(req),
    });

    await notifyUserWithRetry(pool, {
      userId: reqRow.user_id,
      mobile: reqRow.mobile,
      email: reqRow.email,
      type: "VERIFICATION",
      title: `Update Request ${nextStatus}`,
      body:
        decision === "APPROVE" && reqRow.field_name === "educational_documents"
          ? `Your educational documents update request was approved. Uploading updated documents is unlocked for 7 days.${cleanReviewNote ? ` Note: ${cleanReviewNote}` : ""}`
          : `Your request to update ${reqRow.field_name} was ${nextStatus.toLowerCase()}${cleanReviewNote ? `: ${cleanReviewNote}` : ""}.`,
    });

    return NextResponse.json({ id, kind, status: nextStatus });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:UPDATE_REQUEST_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to process update request.", 500);
  } finally {
    conn.release();
  }
}
