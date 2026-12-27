import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, getClientIp, isDemoModeAllowed } from "@/lib/server/auth";
import { requireFeatureEnabled } from "@/lib/server/config-service";
import { checkRateLimit } from "@/lib/server/rate-limit";

/**
 * GET /api/v1/search/nearest-area?lat=..&lng=..
 * Blueprint §7.2: Resolves GPS coordinates server-side to the nearest active
 * configured area using Haversine distance. NEVER returns latitude/longitude.
 */
export async function GET(req: NextRequest) {
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`nearest_area_ip:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", `Too many requests. Retry in ${rl.retryAfterSecs}s.`, 429);
  }

  const geoBlock = await requireFeatureEnabled("geographic_search");
  if (geoBlock && !isDemoModeAllowed()) return geoBlock;

  const rawLat = req.nextUrl.searchParams.get("lat");
  const rawLng = req.nextUrl.searchParams.get("lng");
  if (!rawLat?.trim() || !rawLng?.trim()) {
    return apiError("VALIDATION_ERROR", "Valid numeric lat and lng query parameters are required.", 400);
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return apiError("VALIDATION_ERROR", "Valid numeric lat and lng query parameters are required.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return apiError("NOT_FOUND", "No areas configured in preview mode.", 404);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT a.id, a.name, a.city_id, c.name AS city_name,
            (6371 * ACOS(
              LEAST(1, GREATEST(-1,
                COS(RADIANS(?)) * COS(RADIANS(a.latitude)) *
                COS(RADIANS(a.longitude) - RADIANS(?)) +
                SIN(RADIANS(?)) * SIN(RADIANS(a.latitude))
              ))
            )) AS distance_km
     FROM areas a
     JOIN cities c ON c.id = a.city_id
     WHERE a.is_active = 1 AND c.is_active = 1
     ORDER BY distance_km ASC
     LIMIT 1`,
    [lat, lng, lat]
  );

  if (rows.length === 0) {
    return apiError("NOT_FOUND", "No active service areas configured yet.", 404);
  }

  const nearest = rows[0];
  return NextResponse.json({
    area: {
      id: String(nearest.id),
      name: String(nearest.name),
      city_id: String(nearest.city_id),
      city_name: String(nearest.city_name),
      distance_km: Math.round(Number(nearest.distance_km) * 10) / 10,
    },
  });
}
