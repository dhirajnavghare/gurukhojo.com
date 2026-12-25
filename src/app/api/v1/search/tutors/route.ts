import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { recordApiLatency } from "@/lib/server/metrics";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { apiError, getAuthUser, getClientIp, isMockFallbackAllowed } from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { MOCK_AREAS, MOCK_TUTORS } from "@/lib/mock-data";
import { computeCompositeScore, type TutorCard } from "@/lib/types";

interface TutorRow extends RowDataPacket {
  id: string;
  full_name: string | null;
  bio: string | null;
  years_experience: number | null;
  stream: string | null;
  teaching_mode: "ONLINE" | "OFFLINE" | "BOTH";
  class_type: "SINGLE" | "GROUP";
  availability_status: "AVAILABLE" | "BUSY";
  response_rate: string;
  acceptance_rate: string;
  profile_completeness: number;
  response_penalty_active: number;
  is_verified: number;
  distance_km: number | null;
  service_areas: string | null;
}

interface CoordRow extends RowDataPacket {
  latitude: string;
  longitude: string;
}

/**
 * GET /api/v1/search/tutors
 * MySQL 8 / MariaDB equivalent of v14 search_provider.rs.
 * Uses Haversine great-circle distance instead of Postgres earthdistance.
 */
export async function GET(req: NextRequest) {
  const startedAt = performance.now();
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`search:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", `Too many search requests. Retry in ${rl.retryAfterSecs}s.`, 429);
  }

  const sp = req.nextUrl.searchParams;
  const runtime = await getRuntimeConfig();
  if (!runtime.capabilities.features.guest_browsing.effective) {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return apiError("FEATURE_DISABLED", "Anonymous guest browsing is currently disabled. Please sign in.", 403);
    }
  }
  const subjectId = sp.get("subject_id") || "";
  const levelId = sp.get("level_id") || "";
  const areaId = runtime.capabilities.features.geographic_search.effective ? (sp.get("area_id") || "") : "";
  const mode = sp.get("mode") || "";
  const limit = Math.min(Math.max(Number(sp.get("limit") || 20), 1), 50);

  const cacheKey = `search:tutors:${subjectId}:${levelId}:${areaId}:${mode}:${limit}`;
  const cached = cacheGet<{ tutors: TutorCard[]; next_cursor: null; total_count: number; source: string }>(cacheKey);
  if (cached) {
    recordApiLatency(performance.now() - startedAt);
    return NextResponse.json(cached, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
        "X-Cache": "HIT",
      },
    });
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isMockFallbackAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    const selectedArea = MOCK_AREAS.find((a) => a.id === areaId);
    const tutors = MOCK_TUTORS.filter((t) => {
      if (!t.is_verified) return false;
      if (subjectId && !t.subjects.some((s) => s.subject_id === subjectId && (!levelId || s.level_id === levelId))) return false;
      if (!subjectId && levelId && !t.subjects.some((s) => s.level_id === levelId)) return false;
      if (selectedArea && !t.service_areas.includes(selectedArea.name)) return false;
      if (mode && mode !== "BOTH" && t.teaching_mode !== "BOTH" && t.teaching_mode !== mode) return false;
      return true;
    }).sort((a, b) => b.composite_score - a.composite_score);

    return NextResponse.json({
      tutors: tutors.slice(0, limit),
      next_cursor: null,
      total_count: tutors.length,
      source: "demo",
    });
  }

  try {
    let refLat: number | null = null;
    let refLng: number | null = null;

    if (areaId) {
      const [coords] = await pool.query<CoordRow[]>(
        "SELECT latitude, longitude FROM areas WHERE id = ? LIMIT 1",
        [areaId]
      );
      if (coords.length > 0) {
        refLat = Number(coords[0].latitude);
        refLng = Number(coords[0].longitude);
      }
    }

    const params: Array<string | number> = [];
    let distanceExpr = "NULL AS distance_km";
    if (refLat !== null && refLng !== null) {
      // Compute true per-area Haversine distance, then take nearest area (avoids MIN(lat)/MIN(lng) mismatch)
      distanceExpr = `MIN(6371 * ACOS(
        LEAST(1, GREATEST(-1,
          COS(RADIANS(?)) * COS(RADIANS(a.latitude)) *
          COS(RADIANS(a.longitude) - RADIANS(?)) +
          SIN(RADIANS(?)) * SIN(RADIANS(a.latitude))
        ))
      )) AS distance_km`;
      params.push(refLat, refLng, refLat);
    }

    const where: string[] = [
      "u.account_status = 'ACTIVE'",
      "tp.is_verified = 1",
      "tp.deleted_at IS NULL",
      "u.deleted_at IS NULL",
    ];
    if (subjectId) {
      where.push("EXISTS (SELECT 1 FROM tutor_subjects ts2 WHERE ts2.tutor_id = tp.id AND ts2.subject_id = ?)");
      params.push(subjectId);
    }
    if (levelId) {
      where.push("EXISTS (SELECT 1 FROM tutor_subjects ts3 WHERE ts3.tutor_id = tp.id AND ts3.level_id = ?)");
      params.push(levelId);
    }
    if (areaId) {
      where.push("EXISTS (SELECT 1 FROM tutor_service_areas tsa2 WHERE tsa2.tutor_id = tp.id AND tsa2.area_id = ?)");
      params.push(areaId);
    }
    if (mode && mode !== "BOTH") {
      where.push("(tp.teaching_mode = 'BOTH' OR tp.teaching_mode = ?)");
      params.push(mode);
    }

    const sql = `
      SELECT
        tp.id,
        u.full_name,
        tp.bio,
        tp.years_experience,
        tp.stream,
        tp.teaching_mode,
        tp.class_type,
        tp.availability_status,
        tp.response_rate,
        tp.acceptance_rate,
        tp.profile_completeness,
        IF(tp.penalty_expires_at IS NOT NULL AND tp.penalty_expires_at > NOW(3), 1, 0) AS response_penalty_active,
        tp.is_verified,
        ${distanceExpr},
        GROUP_CONCAT(DISTINCT a.name ORDER BY a.name SEPARATOR '||') AS service_areas
      FROM tutor_profiles tp
      JOIN users u ON u.id = tp.user_id
      LEFT JOIN tutor_service_areas tsa ON tsa.tutor_id = tp.id
      LEFT JOIN areas a ON a.id = tsa.area_id
      WHERE ${where.join(" AND ")}
      GROUP BY tp.id, u.full_name, tp.bio, tp.years_experience, tp.stream,
               tp.teaching_mode, tp.class_type, tp.availability_status,
               tp.response_rate, tp.acceptance_rate, tp.profile_completeness,
               tp.penalty_expires_at, tp.is_verified
      LIMIT ?
    `;
    params.push(limit);

    const [rows] = await pool.query<TutorRow[]>(sql, params);

    // Batch-fetch real subjects/levels for matched tutors (no N+1, no empty array bug)
    const subjectMap = new Map<string, Array<{ subject_id: string; subject_name: string; level_id: string; level_name: string }>>();
    if (rows.length > 0) {
      const ids = rows.map((r) => r.id);
      const placeholders = ids.map(() => "?").join(",");
      const [subRows] = await pool.query<RowDataPacket[]>(
        `SELECT ts.tutor_id, s.id AS subject_id, s.name AS subject_name,
                l.id AS level_id, l.name AS level_name
         FROM tutor_subjects ts
         JOIN subjects s ON s.id = ts.subject_id
         JOIN levels l ON l.id = ts.level_id
         WHERE ts.tutor_id IN (${placeholders})
         ORDER BY s.name`,
        ids
      );
      for (const sr of subRows) {
        const list = subjectMap.get(sr.tutor_id) ?? [];
        list.push({
          subject_id: sr.subject_id,
          subject_name: sr.subject_name,
          level_id: sr.level_id,
          level_name: sr.level_name,
        });
        subjectMap.set(sr.tutor_id, list);
      }
    }

    const tutors: TutorCard[] = rows
      .map((r) => {
        const resp = Number(r.response_rate);
        const acc = Number(r.acceptance_rate);
        const comp = Number(r.profile_completeness);
        const dist = r.distance_km !== null ? Math.round(Number(r.distance_km) * 10) / 10 : null;
        const penalty = Boolean(r.response_penalty_active);
        return {
          id: r.id,
          full_name: r.full_name ?? "Verified Tutor",
          bio: r.bio ?? "",
          years_experience: r.years_experience ?? 0,
          stream: r.stream ?? "General",
          teaching_mode: r.teaching_mode,
          class_type: r.class_type,
          availability_status: r.availability_status,
          response_rate: resp,
          acceptance_rate: acc,
          profile_completeness: comp,
          composite_score: computeCompositeScore(resp, acc, comp, dist, penalty),
          distance_km: dist,
          service_areas: r.service_areas ? r.service_areas.split("||") : [],
          subjects: subjectMap.get(r.id) ?? [],
          is_verified: Boolean(r.is_verified),
          response_penalty_active: penalty,
        };
      })
      .sort((a, b) => b.composite_score - a.composite_score);

    const payload = {
      tutors,
      next_cursor: null,
      total_count: tutors.length,
      source: "mysql",
    };
    cacheSet(cacheKey, payload, 60 * 1000);
    recordApiLatency(performance.now() - startedAt);

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
        "X-Cache": "MISS",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error_code: "INTERNAL_ERROR",
        message: "Failed to query verified tutors from MySQL",
        timestamp: new Date().toISOString(),
        request_id: `req_${Date.now()}`,
        detail: process.env.NODE_ENV === "development" && err instanceof Error ? err.message : undefined,
      },
      { status: 500 }
    );
  }
}
