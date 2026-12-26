import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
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

/** GET /api/v1/admin/areas — Admin view including lat/lng (never returned in public APIs). */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ areas: [] });
  }
  const cityId = req.nextUrl.searchParams.get("city_id");
  const where = cityId ? "WHERE a.city_id = ?" : "";
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT a.id, a.city_id, c.name AS city_name, a.name, a.pincode, a.latitude, a.longitude, a.is_active
     FROM areas a JOIN cities c ON c.id = a.city_id ${where} ORDER BY c.name, a.name LIMIT 500`,
    cityId ? [cityId] : []
  );
  return NextResponse.json({ areas: rows });
}

/** POST /api/v1/admin/areas — Create or toggle a service area (§7.2, §18.5.3). */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { id, city_id, name, pincode, latitude, longitude, is_active = true, action = "create" } =
    (await req.json().catch(() => ({}))) as {
      id?: string;
      city_id?: string;
      name?: string;
      pincode?: string;
      latitude?: number;
      longitude?: number;
      is_active?: boolean;
      action?: "create" | "toggle";
    };

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: id || uuidv7(), is_active }, { status: action === "toggle" ? 200 : 201 });
  }

  if (action === "toggle") {
    if (!id) return apiError("VALIDATION_ERROR", "id is required to toggle area.", 400);
    const [upd] = await pool.query<ResultSetHeader>("UPDATE areas SET is_active = ? WHERE id = ?", [is_active ? 1 : 0, id]);
    if (upd.affectedRows === 0) return apiError("NOT_FOUND", "Area not found.", 404);
    cacheInvalidatePrefix("search:");
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "AREA_TOGGLED",
      entityType: "areas",
      entityId: id,
      newValue: { is_active: Boolean(is_active) },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ id, is_active: Boolean(is_active) });
  }

  if (
    !city_id ||
    !name?.trim() ||
    name.trim().length > 120 ||
    !/^\d{6}$/.test(String(pincode || "")) ||
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return apiError(
      "VALIDATION_ERROR",
      "city_id, name (max 120 chars), 6-digit pincode, and valid finite latitude/longitude are required.",
      400
    );
  }

  const [cityRows] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM cities WHERE id = ? LIMIT 1",
    [city_id]
  );
  if (cityRows.length === 0) {
    return apiError("VALIDATION_ERROR", "Selected city_id does not exist.", 400);
  }

  const areaId = uuidv7();
  try {
    await pool.query(
      `INSERT INTO areas (id, city_id, name, pincode, latitude, longitude, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [areaId, city_id, name.trim(), String(pincode), latitude, longitude, Boolean(is_active) ? 1 : 0, auth.user.sub]
    );
  } catch (err) {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      return apiError("CONFLICT", `Area "${name.trim()}" already exists in this city.`, 409);
    }
    throw err;
  }
  cacheInvalidatePrefix("search:");
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "AREA_CREATED",
    entityType: "areas",
    entityId: areaId,
    newValue: { city_id, name: name.trim(), pincode },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ id: areaId }, { status: 201 });
}
