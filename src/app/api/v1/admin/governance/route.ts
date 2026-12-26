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

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ cities: [], caps: [], agencies: [] });
  }

  const [cities] = await pool.query<RowDataPacket[]>(
    `SELECT c.id, c.name, c.state, c.is_active,
            (SELECT COUNT(*) FROM areas a WHERE a.city_id = c.id AND a.is_active = 1) AS area_count,
            (SELECT COUNT(*) FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id WHERE tp.city_id = c.id AND tp.deleted_at IS NULL AND u.account_status = 'ACTIVE' AND tp.is_verified = 1) AS active_tutors
     FROM cities c ORDER BY c.name LIMIT 200`
  );
  const [caps] = await pool.query<RowDataPacket[]>(
    `SELECT dc.id, dc.subject_id, dc.level_id, s.name AS subject_name, l.name AS level_name, dc.pincode, dc.max_tutors
     FROM tutor_density_caps dc
     JOIN subjects s ON s.id = dc.subject_id
     JOIN levels l ON l.id = dc.level_id
     ORDER BY s.name, dc.pincode LIMIT 200`
  );
  const [agencies] = await pool.query<RowDataPacket[]>(
    `SELECT ap.id, ap.agency_name, ap.contact_person, c.name AS city_name, ap.gst_number,
            ap.staff_limit, ap.commission_rate, ap.last_active_at, u.account_status
     FROM agency_profiles ap
     JOIN users u ON u.id = ap.user_id
     LEFT JOIN cities c ON c.id = ap.city_id
     WHERE ap.deleted_at IS NULL LIMIT 200`
  );
  return NextResponse.json({ cities, caps, agencies });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { resource, ...data } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), resource });
  }

  if (resource === "city") {
    const cityName = typeof data.name === "string" ? data.name.trim() : "";
    if (!cityName || cityName.length > 100) {
      return apiError("VALIDATION_ERROR", "Valid city name (1-100 chars) is required.", 400);
    }
    const stateName = typeof data.state === "string" && data.state.trim() ? data.state.trim().slice(0, 100) : null;
    const id = uuidv7();
    try {
      await pool.query(
        "INSERT INTO cities (id, name, state, is_active, created_by) VALUES (?, ?, ?, ?, ?)",
        [id, cityName, stateName, data.is_active === true ? 1 : 0, auth.user.sub]
      );
    } catch (err) {
      if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
        return apiError("CONFLICT", `City "${cityName}" already exists.`, 409);
      }
      throw err;
    }
    cacheInvalidatePrefix("search:");
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "CITY_CREATED",
      entityType: "cities",
      entityId: id,
      newValue: { name: cityName, state: stateName },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ id }, { status: 201 });
  }
  if (resource === "toggle_city") {
    if (typeof data.id !== "string" || !data.id || typeof data.is_active !== "boolean") {
      return apiError("VALIDATION_ERROR", "City id and boolean is_active are required.", 400);
    }
    const [upd] = await pool.query<ResultSetHeader>("UPDATE cities SET is_active = ? WHERE id = ?", [data.is_active ? 1 : 0, data.id]);
    if (upd.affectedRows === 0) return apiError("NOT_FOUND", "City not found.", 404);
    cacheInvalidatePrefix("search:");
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "CITY_TOGGLED",
      entityType: "cities",
      entityId: data.id,
      newValue: { is_active: data.is_active },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ id: data.id, is_active: data.is_active });
  }
  if (resource === "density_cap") {
    const pincode = String(data.pincode || "");
    const maxTutors = Number(data.max_tutors);
    if (
      typeof data.subject_id !== "string" || !data.subject_id ||
      typeof data.level_id !== "string" || !data.level_id ||
      !/^\d{6}$/.test(pincode) ||
      !Number.isInteger(maxTutors) || maxTutors < 1 || maxTutors > 500
    ) {
      return apiError("VALIDATION_ERROR", "Valid subject_id, level_id, 6-digit pincode, and max_tutors (1-500) are required.", 400);
    }
    const [pairRows] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM subjects WHERE id = ? AND level_id = ? AND deleted_at IS NULL LIMIT 1",
      [data.subject_id, data.level_id]
    );
    if (pairRows.length === 0) {
      return apiError("VALIDATION_ERROR", "Invalid subject_id and level_id combination.", 400);
    }
    const id = uuidv7();
    await pool.query(
      `INSERT INTO tutor_density_caps (id, subject_id, level_id, pincode, max_tutors, created_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE max_tutors = VALUES(max_tutors)`,
      [id, data.subject_id, data.level_id, pincode, maxTutors, auth.user.sub]
    );
    const [savedCap] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM tutor_density_caps WHERE subject_id = ? AND level_id = ? AND pincode = ? LIMIT 1",
      [data.subject_id, data.level_id, pincode]
    );
    const savedId = savedCap[0]?.id ? String(savedCap[0].id) : id;
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "DENSITY_CAP_SET",
      entityType: "tutor_density_caps",
      entityId: savedId,
      newValue: { pincode, max_tutors: maxTutors },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ id: savedId }, { status: 201 });
  }
  if (resource === "remove_density_cap") {
    if (typeof data.id !== "string" || !data.id) {
      return apiError("VALIDATION_ERROR", "Density cap id is required.", 400);
    }
    const [prevRows] = await pool.query<RowDataPacket[]>(
      "SELECT subject_id, level_id, pincode, max_tutors FROM tutor_density_caps WHERE id = ? LIMIT 1",
      [data.id]
    );
    if (prevRows.length === 0) return apiError("NOT_FOUND", "Density cap not found.", 404);
    await pool.query("DELETE FROM tutor_density_caps WHERE id = ?", [data.id]);
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "DENSITY_CAP_REMOVED",
      entityType: "tutor_density_caps",
      entityId: data.id,
      oldValue: prevRows[0],
      newValue: null,
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ id: data.id, removed: true });
  }
  return apiError("VALIDATION_ERROR", "Unknown resource type.", 400);
}
