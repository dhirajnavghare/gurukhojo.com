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
import { recordAbuseFlag } from "@/lib/server/fraud";
import { isAreaAtDensityCap, recomputeTutorCompleteness } from "@/lib/server/governance";
import { checkRateLimit } from "@/lib/server/rate-limit";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Demo mode", completeness: 100 });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM tutor_profiles WHERE user_id = ? LIMIT 1",
    [auth.user.sub]
  );
  if (rows.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor profile not found.", 404);
  const profile = rows[0];
  const [subjects] = await pool.query<RowDataPacket[]>(
    "SELECT subject_id, level_id FROM tutor_subjects WHERE tutor_id = ?",
    [profile.id]
  );
  const [areas] = await pool.query<RowDataPacket[]>(
    "SELECT area_id FROM tutor_service_areas WHERE tutor_id = ?",
    [profile.id]
  );
  return NextResponse.json({
    ...profile,
    subject_pairs: subjects.map((s) => ({
      subject_id: String(s.subject_id),
      level_id: String(s.level_id),
    })),
    service_area_ids: areas.map((a) => String(a.area_id)),
  });
}

/** Handles freely editable fields + wizard step1/2/3 updates with §2.3 completeness recalculation. */
export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  // §16.7: Maximum 10 profile update submissions per tutor per hour
  const rl = checkRateLimit(`tutor_profile_upd:${auth.user.sub}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) {
    await recordAbuseFlag({
      entityType: "tutor_account",
      entityValue: auth.user.sub,
      reason: "PROFILE_UPDATE_RATE_LIMIT",
    });
    return apiError(
      "RATE_LIMIT_EXCEEDED",
      `Maximum 10 profile updates per hour. Retry in ${rl.retryAfterSecs}s.`,
      429
    );
  }
  const body = await req.json().catch(() => ({}));
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Profile updated (demo)", profile_completeness: 100 });
  }

  const [tpRows] = await pool.query<RowDataPacket[]>(
    `SELECT tp.id, tp.is_verified, tp.agency_id, ap.city_id AS agency_city_id
     FROM tutor_profiles tp
     LEFT JOIN agency_profiles ap ON ap.id = tp.agency_id
     WHERE tp.user_id = ? LIMIT 1`,
    [auth.user.sub]
  );
  if (tpRows.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor profile not found.", 404);
  const tutorId = tpRows[0].id;
  const isVerified = Boolean(tpRows[0].is_verified);
  const agencyCityId = tpRows[0].agency_city_id ? String(tpRows[0].agency_city_id) : null;

  // Enforce locked fields post-approval (§8.4)
  if (isVerified && (body.stream !== undefined || body.subjects !== undefined)) {
    return apiError(
      "LOCKED_FIELD_CHANGE_REQUIRES_REQUEST",
      "Stream and subjects are locked post-approval. Submit an Update Request.",
      403
    );
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (body.bio !== undefined && (typeof body.bio !== "string" || body.bio.length > 2000)) {
      await conn.rollback();
      return apiError("VALIDATION_ERROR", "bio must be a string up to 2000 characters.", 400);
    }
    if (
      body.years_experience !== undefined &&
      body.years_experience !== null &&
      (!Number.isFinite(Number(body.years_experience)) ||
        Number(body.years_experience) < 0 ||
        Number(body.years_experience) > 70)
    ) {
      await conn.rollback();
      return apiError("VALIDATION_ERROR", "years_experience must be between 0 and 70.", 400);
    }
    if (body.photo_s3_key !== undefined && body.photo_s3_key !== null) {
      const pk = String(body.photo_s3_key);
      const validPhotoKey =
        pk.length <= 300 &&
        !pk.includes("..") &&
        !pk.includes("://") &&
        !pk.includes("\\") &&
        (pk.startsWith(`tutors/${tutorId}/`) ||
          new RegExp(`^[a-zA-Z0-9._-]+/tutors/${tutorId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`).test(pk));
      if (!validPhotoKey) {
        await conn.rollback();
        return apiError(
          "VALIDATION_ERROR",
          "photo_s3_key must reference a private object key owned by your tutor account (never a public URL).",
          400
        );
      }
    }
    if (body.bio !== undefined || body.years_experience !== undefined || body.photo_s3_key !== undefined) {
      await conn.query(
        `UPDATE tutor_profiles
         SET bio = COALESCE(?, bio),
             years_experience = COALESCE(?, years_experience),
             photo_s3_key = COALESCE(?, photo_s3_key)
         WHERE id = ?`,
        [body.bio ?? null, body.years_experience ?? null, body.photo_s3_key ?? null, tutorId]
      );
    }
    if (
      body.teaching_mode !== undefined &&
      !["ONLINE", "OFFLINE", "BOTH"].includes(String(body.teaching_mode))
    ) {
      await conn.rollback();
      return apiError("VALIDATION_ERROR", "teaching_mode must be ONLINE, OFFLINE, or BOTH.", 400);
    }
    if (
      body.class_type !== undefined &&
      !["SINGLE", "GROUP"].includes(String(body.class_type))
    ) {
      await conn.rollback();
      return apiError("VALIDATION_ERROR", "class_type must be SINGLE or GROUP.", 400);
    }
    if (body.teaching_mode !== undefined || body.class_type !== undefined) {
      await conn.query(
        `UPDATE tutor_profiles
         SET teaching_mode = COALESCE(?, teaching_mode),
             class_type = COALESCE(?, class_type)
         WHERE id = ?`,
        [body.teaching_mode ?? null, body.class_type ?? null, tutorId]
      );
    }
    if (Array.isArray(body.service_area_ids)) {
      const uniqueAreaIds: string[] = Array.from(
        new Set<string>(
          body.service_area_ids.map((id: unknown) => String(id).trim()).filter(Boolean)
        )
      );
      if (uniqueAreaIds.length > 5) {
        await conn.rollback();
        return apiError("SERVICE_AREA_LIMIT_REACHED", "Max 5 service areas allowed.", 422);
      }
      // Blueprint §13.4: Prevent bypassing density cap via service-area swap
      for (const areaId of uniqueAreaIds) {
        const capCheck = await isAreaAtDensityCap(conn, tutorId, areaId);
        if (capCheck.capped) {
          await conn.rollback();
          return apiError("SERVICE_AREA_CAP_REACHED", capCheck.detail || "Service area density cap reached.", 422);
        }
      }
      const resolvedAreas: Array<{ id: string; pincode: string; cityId: string }> = [];
      const distinctCities = new Set<string>();
      for (const areaId of uniqueAreaIds) {
        const [areaRows] = await conn.query<RowDataPacket[]>(
          "SELECT city_id, pincode FROM areas WHERE id = ? AND is_active = 1 LIMIT 1",
          [areaId]
        );
        if (areaRows.length === 0) {
          await conn.rollback();
          return apiError("VALIDATION_ERROR", `Invalid or inactive service area: ${areaId}.`, 400);
        }
        const areaCityId = String(areaRows[0].city_id);
        distinctCities.add(areaCityId);
        resolvedAreas.push({ id: areaId, pincode: String(areaRows[0].pincode), cityId: areaCityId });
      }
      if (distinctCities.size > 1) {
        await conn.rollback();
        return apiError(
          "SINGLE_CITY_VIOLATION",
          "All service areas must belong to the same city.",
          422
        );
      }
      if (agencyCityId && distinctCities.size === 1 && !distinctCities.has(agencyCityId)) {
        await conn.rollback();
        return apiError(
          "SINGLE_CITY_VIOLATION",
          "Affiliated tutor service areas must remain inside their agency's assigned city.",
          422
        );
      }
      await conn.query("DELETE FROM tutor_service_areas WHERE tutor_id = ?", [tutorId]);
      for (const area of resolvedAreas) {
        await conn.query(
          "INSERT INTO tutor_service_areas (id, tutor_id, area_id, pincode) VALUES (?, ?, ?, ?)",
          [uuidv7(), tutorId, area.id, area.pincode]
        );
      }
      if (resolvedAreas.length > 0) {
        await conn.query("UPDATE tutor_profiles SET city_id = ? WHERE id = ?", [
          resolvedAreas[0].cityId,
          tutorId,
        ]);
      }
      cacheInvalidatePrefix("search:tutors:");
    }
    if (!isVerified && body.stream !== undefined) {
      await conn.query("UPDATE tutor_profiles SET stream = ? WHERE id = ?", [body.stream, tutorId]);
    }
    if (!isVerified && Array.isArray(body.subjects)) {
      const seenPairs = new Set<string>();
      const validPairs: Array<{ subject_id: string; level_id: string }> = [];
      for (const rawPair of body.subjects) {
        const subjId = typeof rawPair?.subject_id === "string" ? rawPair.subject_id.trim() : "";
        const lvlId = typeof rawPair?.level_id === "string" ? rawPair.level_id.trim() : "";
        if (!subjId || !lvlId) {
          await conn.rollback();
          return apiError("VALIDATION_ERROR", "Each subject entry requires valid subject_id and level_id.", 400);
        }
        const key = `${subjId}|${lvlId}`;
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          validPairs.push({ subject_id: subjId, level_id: lvlId });
        }
      }
      if (validPairs.length > 20) {
        await conn.rollback();
        return apiError("SUBJECT_LIMIT_REACHED", "Max 20 subjects allowed.", 422);
      }
      for (const pair of validPairs) {
        const [okSubj] = await conn.query<RowDataPacket[]>(
          "SELECT id FROM subjects WHERE id = ? AND level_id = ? AND deleted_at IS NULL LIMIT 1",
          [pair.subject_id, pair.level_id]
        );
        if (okSubj.length === 0) {
          await conn.rollback();
          return apiError("VALIDATION_ERROR", `Invalid subject/level pair: ${pair.subject_id}.`, 400);
        }
      }
      await conn.query("DELETE FROM tutor_subjects WHERE tutor_id = ?", [tutorId]);
      for (const pair of validPairs) {
        await conn.query(
          "INSERT INTO tutor_subjects (id, tutor_id, subject_id, level_id) VALUES (?, ?, ?, ?)",
          [uuidv7(), tutorId, pair.subject_id, pair.level_id]
        );
      }
    }

    // Recalculate completeness per exact Blueprint §2.3 formula (shared helper)
    const score = await recomputeTutorCompleteness(conn, tutorId);
    await conn.commit();
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "TUTOR_PROFILE_UPDATED",
      entityType: "tutor_profiles",
      entityId: tutorId,
      newValue: {
        fields: Object.keys(body || {}),
        profile_completeness: score,
      },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ message: "Profile updated.", tutor_id: tutorId, profile_completeness: score });
  } catch (err) {
    await conn.rollback();
    console.error("[TUTOR:PROFILE_UPDATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("VALIDATION_ERROR", "Could not update tutor profile. Verify limits and try again.", 400);
  } finally {
    conn.release();
  }
}
