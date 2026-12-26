import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { recordApiLatency } from "@/lib/server/metrics";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { apiError, getAuthUser, getClientIp, isMockFallbackAllowed } from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { MOCK_AREAS, MOCK_SUBJECT_HIERARCHY, MOCK_TUTORS } from "@/lib/mock-data";
import { computeCompositeScore, type TutorCard } from "@/lib/types";

const SUBJECT_ALIASES: Record<string, string> = {
  maths: "math",
  sci: "science",
  phy: "physics",
  chem: "chemistry",
  bio: "biology",
  eng: "english",
  sst: "social",
  cs: "computer",
};

function normalizeSearchQuery(raw: string): string {
  const lower = raw.trim().toLowerCase().slice(0, 80);
  return SUBJECT_ALIASES[lower] ?? lower;
}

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
  const guestBrowsing = runtime.capabilities.features.guest_browsing.effective;
  if (!guestBrowsing) {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return apiError("FEATURE_DISABLED", "Anonymous guest browsing is currently disabled. Please sign in.", 403);
    }
  }
  const cacheControlHeader = guestBrowsing
    ? "public, s-maxage=60, stale-while-revalidate=120"
    : "private, no-store";
  const categoryId = sp.get("category_id") || "";
  const boardId = sp.get("board_id") || "";
  const subjectId = sp.get("subject_id") || "";
  const levelId = sp.get("level_id") || "";
  const geoEnabled = runtime.capabilities.features.geographic_search.effective;
  const cityId = geoEnabled ? (sp.get("city_id") || "") : "";
  const areaId = geoEnabled ? (sp.get("area_id") || "") : "";
  const rawMode = (sp.get("mode") || "").toUpperCase();
  const mode = rawMode === "ONLINE" || rawMode === "OFFLINE" || rawMode === "BOTH" ? rawMode : "";
  const rawSort = (sp.get("sort") || "BEST").toUpperCase();
  const sort =
    rawSort === "RESPONSE" || rawSort === "DISTANCE" || rawSort === "EXPERIENCE"
      ? rawSort
      : "BEST";
  const availableOnly = sp.get("available_only") === "1" || sp.get("available_only") === "true";
  const qRaw = normalizeSearchQuery(sp.get("q") || "");
  const rawLimit = Number(sp.get("limit") || 20);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 50) : 20;
  const rawCursor = sp.get("cursor") || sp.get("offset") || "0";
  const offset = Math.max(0, Math.min(10000, Number.parseInt(rawCursor, 10) || 0));

  const cacheKey = `search:tutors:${categoryId.slice(0, 40)}:${boardId.slice(0, 40)}:${subjectId.slice(0, 40)}:${levelId.slice(0, 40)}:${cityId.slice(0, 40)}:${areaId.slice(0, 40)}:${mode}:${sort}:${availableOnly ? 1 : 0}:${qRaw}:${limit}:${offset}`;
  const cached = cacheGet<{ tutors: TutorCard[]; next_cursor: string | null; total_count: number; source: string }>(cacheKey);
  if (cached) {
    recordApiLatency(performance.now() - startedAt);
    return NextResponse.json(cached, {
      headers: {
        "Cache-Control": cacheControlHeader,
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
    const cityAreaNames = cityId
      ? new Set(MOCK_AREAS.filter((a) => a.city_id === cityId).map((a) => a.name))
      : null;
    const allowedLevelIds = (() => {
      if (!categoryId && !boardId) return null;
      const set = new Set<string>();
      for (const cat of MOCK_SUBJECT_HIERARCHY) {
        if (categoryId && cat.id !== categoryId) continue;
        for (const board of cat.boards) {
          if (boardId && board.id !== boardId) continue;
          for (const lvl of board.levels) set.add(lvl.id);
        }
      }
      return set;
    })();
    const qLower = qRaw.toLowerCase();
    const tutors = MOCK_TUTORS.filter((t) => {
      if (!t.is_verified) return false;
      if (allowedLevelIds && !t.subjects.some((s) => allowedLevelIds.has(s.level_id))) return false;
      if (subjectId && !t.subjects.some((s) => s.subject_id === subjectId && (!levelId || s.level_id === levelId))) return false;
      if (!subjectId && levelId && !t.subjects.some((s) => s.level_id === levelId)) return false;
      if (cityAreaNames && !t.service_areas.some((a) => cityAreaNames.has(a))) return false;
      if (selectedArea && !t.service_areas.includes(selectedArea.name)) return false;
      if (mode && mode !== "BOTH" && t.teaching_mode !== "BOTH" && t.teaching_mode !== mode) return false;
      if (availableOnly && t.availability_status !== "AVAILABLE") return false;
      if (qLower) {
        const hit =
          t.full_name.toLowerCase().includes(qLower) ||
          t.stream.toLowerCase().includes(qLower) ||
          t.bio.toLowerCase().includes(qLower) ||
          t.service_areas.some((a) => a.toLowerCase().includes(qLower)) ||
          t.subjects.some((s) => s.subject_name.toLowerCase().includes(qLower));
        if (!hit) return false;
      }
      return true;
    }).sort((a, b) => {
      if (sort === "RESPONSE") return b.response_rate - a.response_rate;
      if (sort === "DISTANCE") return (a.distance_km ?? 999) - (b.distance_km ?? 999);
      if (sort === "EXPERIENCE") return b.years_experience - a.years_experience;
      return b.composite_score - a.composite_score;
    });

    const pageSlice = tutors.slice(offset, offset + limit);
    const hasMore = tutors.length > offset + limit;
    return NextResponse.json({
      tutors: pageSlice,
      next_cursor: hasMore ? String(offset + limit) : null,
      total_count: tutors.length,
      source: "demo",
    });
  }

  try {
    let refLat: number | null = null;
    let refLng: number | null = null;

    if (areaId) {
      const [coords] = await pool.query<CoordRow[]>(
        "SELECT latitude, longitude FROM areas WHERE id = ? AND is_active = 1 LIMIT 1",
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
    if (categoryId) {
      where.push(
        `EXISTS (
           SELECT 1 FROM tutor_subjects ts_c
           JOIN levels l_c ON l_c.id = ts_c.level_id
           JOIN boards b_c ON b_c.id = l_c.board_id
           WHERE ts_c.tutor_id = tp.id AND b_c.category_id = ?
         )`
      );
      params.push(categoryId);
    }
    if (boardId) {
      where.push(
        `EXISTS (
           SELECT 1 FROM tutor_subjects ts_b
           JOIN levels l_b ON l_b.id = ts_b.level_id
           WHERE ts_b.tutor_id = tp.id AND l_b.board_id = ?
         )`
      );
      params.push(boardId);
    }
    if (subjectId) {
      where.push("EXISTS (SELECT 1 FROM tutor_subjects ts2 WHERE ts2.tutor_id = tp.id AND ts2.subject_id = ?)");
      params.push(subjectId);
    }
    if (levelId) {
      where.push("EXISTS (SELECT 1 FROM tutor_subjects ts3 WHERE ts3.tutor_id = tp.id AND ts3.level_id = ?)");
      params.push(levelId);
    }
    if (cityId) {
      where.push(
        "EXISTS (SELECT 1 FROM tutor_service_areas tsa3 JOIN areas a3 ON a3.id = tsa3.area_id WHERE tsa3.tutor_id = tp.id AND a3.city_id = ?)"
      );
      params.push(cityId);
    }
    if (areaId) {
      where.push("EXISTS (SELECT 1 FROM tutor_service_areas tsa2 WHERE tsa2.tutor_id = tp.id AND tsa2.area_id = ?)");
      params.push(areaId);
    }
    if (mode && mode !== "BOTH") {
      where.push("(tp.teaching_mode = 'BOTH' OR tp.teaching_mode = ?)");
      params.push(mode);
    }
    if (availableOnly) {
      where.push("tp.availability_status = 'AVAILABLE'");
    }
    if (qRaw) {
      const escaped = `%${qRaw.replace(/[\\%_]/g, "\\$&")}%`;
      where.push(
        `(u.full_name LIKE ? OR tp.stream LIKE ? OR tp.bio LIKE ?
          OR EXISTS (
            SELECT 1 FROM tutor_subjects ts_q
            JOIN subjects s_q ON s_q.id = ts_q.subject_id
            WHERE ts_q.tutor_id = tp.id AND s_q.name LIKE ?
          )
          OR EXISTS (
            SELECT 1 FROM tutor_service_areas tsa_q
            JOIN areas a_q ON a_q.id = tsa_q.area_id
            WHERE tsa_q.tutor_id = tp.id AND a_q.name LIKE ?
          ))`
      );
      params.push(escaped, escaped, escaped, escaped, escaped);
    }

    const penaltyExpr = "IF(tp.penalty_expires_at IS NOT NULL AND tp.penalty_expires_at > NOW(3), 0.5, 1.0)";
    const baseScoreOrder =
      refLat !== null && refLng !== null
        ? `((0.4 * (tp.response_rate / 100.0) + 0.3 * (tp.acceptance_rate / 100.0) + 0.15 * (1.0 / (1.0 + distance_km)) + 0.15 * (tp.profile_completeness / 100.0)) * ${penaltyExpr}) DESC, distance_km ASC, tp.id ASC`
        : `((0.4 * (tp.response_rate / 100.0) + 0.3 * (tp.acceptance_rate / 100.0) + 0.15 * 0.5 + 0.15 * (tp.profile_completeness / 100.0)) * ${penaltyExpr}) DESC, tp.response_rate DESC, tp.id ASC`;
    const orderBy =
      sort === "RESPONSE"
        ? "tp.response_rate DESC, tp.acceptance_rate DESC, tp.id ASC"
        : sort === "DISTANCE" && refLat !== null && refLng !== null
        ? "distance_km ASC, tp.response_rate DESC, tp.id ASC"
        : sort === "EXPERIENCE"
        ? "COALESCE(tp.years_experience, 0) DESC, tp.response_rate DESC, tp.id ASC"
        : baseScoreOrder;

    const countWhere = [...where];
    const countParams = refLat !== null && refLng !== null ? params.slice(3) : params;
    const [[countRow]] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT tp.id) AS total_count
       FROM tutor_profiles tp
       JOIN users u ON u.id = tp.user_id
       WHERE ${countWhere.join(" AND ")}`,
      countParams
    );
    const totalCount = Number(countRow?.total_count ?? 0);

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
      LEFT JOIN areas a ON a.id = tsa.area_id AND a.is_active = 1
      WHERE ${where.join(" AND ")}
      GROUP BY tp.id, u.full_name, tp.bio, tp.years_experience, tp.stream,
               tp.teaching_mode, tp.class_type, tp.availability_status,
               tp.response_rate, tp.acceptance_rate, tp.profile_completeness,
               tp.penalty_expires_at, tp.is_verified
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `;
    params.push(limit + 1, offset);

    const [rawRows] = await pool.query<TutorRow[]>(sql, params);
    const hasMore = rawRows.length > limit;
    const rows = hasMore ? rawRows.slice(0, limit) : rawRows;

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
         WHERE ts.tutor_id IN (${placeholders}) AND s.deleted_at IS NULL AND l.deleted_at IS NULL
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

    const tutors: TutorCard[] = rows.map((r) => {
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
    });

    const payload = {
      tutors,
      next_cursor: hasMore ? String(offset + limit) : null,
      total_count: totalCount,
      source: "mysql",
    };
    cacheSet(cacheKey, payload, 60 * 1000);
    recordApiLatency(performance.now() - startedAt);

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": cacheControlHeader,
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
