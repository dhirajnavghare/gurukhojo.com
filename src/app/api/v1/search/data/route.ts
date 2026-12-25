import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { apiError, isMockFallbackAllowed } from "@/lib/server/auth";
import { MOCK_AREAS, MOCK_SUBJECT_HIERARCHY } from "@/lib/mock-data";
import type { AreaPublic, SubjectHierarchyFull } from "@/lib/types";

interface AreaRow extends RowDataPacket {
  id: string;
  city_id: string;
  city_name: string;
  name: string;
  pincode: string;
  is_active: number;
}

interface HierarchyRow extends RowDataPacket {
  cat_id: string;
  cat_name: string;
  board_id: string | null;
  board_name: string | null;
  level_id: string | null;
  level_name: string | null;
  sort_order: number | null;
  subject_id: string | null;
  subject_name: string | null;
}

/**
 * GET /api/v1/search/data
 * Public. Returns 4-tier subject hierarchy + active areas (never lat/lng).
 */
export async function GET() {
  const cacheKey = "search:data";
  const cached = cacheGet<{ categories: SubjectHierarchyFull[]; areas: AreaPublic[]; source: string }>(cacheKey);
  if (cached) {
    return NextResponse.json(cached, {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        "X-Cache": "HIT",
      },
    });
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isMockFallbackAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    return NextResponse.json(
      { categories: MOCK_SUBJECT_HIERARCHY, areas: MOCK_AREAS, source: "demo" },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
          "X-Cache": "MISS",
        },
      }
    );
  }

  try {
    const [areaRows] = await pool.query<AreaRow[]>(
      `SELECT a.id, a.city_id, c.name AS city_name, a.name, a.pincode, a.is_active
       FROM areas a
       JOIN cities c ON c.id = a.city_id
       WHERE a.is_active = 1 AND c.is_active = 1
       ORDER BY c.name, a.name`
    );

    const [hierRows] = await pool.query<HierarchyRow[]>(
      `SELECT
         sc.id AS cat_id, sc.name AS cat_name,
         b.id AS board_id, b.name AS board_name,
         l.id AS level_id, l.name AS level_name, l.sort_order,
         s.id AS subject_id, s.name AS subject_name
       FROM subject_categories sc
       LEFT JOIN boards b ON b.category_id = sc.id AND b.deleted_at IS NULL
       LEFT JOIN levels l ON l.board_id = b.id AND l.deleted_at IS NULL
       LEFT JOIN subjects s ON s.level_id = l.id AND s.deleted_at IS NULL
       WHERE sc.deleted_at IS NULL
       ORDER BY sc.name, b.name, l.sort_order, s.name`
    );

    const catMap = new Map<string, SubjectHierarchyFull>();
    for (const r of hierRows) {
      if (!catMap.has(r.cat_id)) {
        catMap.set(r.cat_id, { id: r.cat_id, name: r.cat_name, boards: [] });
      }
      const cat = catMap.get(r.cat_id)!;
      if (!r.board_id || !r.board_name) continue;
      let board = cat.boards.find((b) => b.id === r.board_id);
      if (!board) {
        board = { id: r.board_id, name: r.board_name, levels: [] };
        cat.boards.push(board);
      }
      if (!r.level_id || !r.level_name) continue;
      let level = board.levels.find((l) => l.id === r.level_id);
      if (!level) {
        level = {
          id: r.level_id,
          name: r.level_name,
          sort_order: r.sort_order ?? 0,
          subjects: [],
        };
        board.levels.push(level);
      }
      if (r.subject_id && r.subject_name) {
        level.subjects.push({ id: r.subject_id, name: r.subject_name });
      }
    }

    const areas: AreaPublic[] = areaRows.map((a) => ({
      id: a.id,
      city_id: a.city_id,
      city_name: a.city_name,
      name: a.name,
      pincode: a.pincode,
      is_active: Boolean(a.is_active),
    }));

    const payload = {
      categories: Array.from(catMap.values()),
      areas,
      source: "mysql",
    };
    cacheSet(cacheKey, payload, 5 * 60 * 1000);

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        "X-Cache": "MISS",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error_code: "INTERNAL_ERROR",
        message: "Failed to load search metadata from MySQL",
        timestamp: new Date().toISOString(),
        request_id: `req_${Date.now()}`,
        detail: process.env.NODE_ENV === "development" && err instanceof Error ? err.message : undefined,
      },
      { status: 500 }
    );
  }
}
