import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, isDemoModeAllowed, isSameOriginRequest, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["STUDENT"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ full_name: "Aarav Mehta", area_id: null, source: "demo" });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT sp.id, COALESCE(sp.full_name, u.full_name) AS full_name, sp.area_id, sp.updated_at,
            u.email, u.mobile
     FROM users u
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     WHERE u.id = ? LIMIT 1`,
    [auth.user.sub]
  );
  return NextResponse.json(rows[0] ?? null);
}

export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["STUDENT"]);
  if ("error" in auth) return auth.error;
  const { full_name, area_id } = (await req.json().catch(() => ({}))) as {
    full_name?: string;
    area_id?: string | null;
  };
  if (full_name !== undefined && (typeof full_name !== "string" || full_name.length > 120)) {
    return apiError("VALIDATION_ERROR", "full_name must be a string up to 120 characters.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Saved (demo)", full_name, area_id });
  }
  if (area_id) {
    const [areaRows] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM areas WHERE id = ? AND is_active = 1 LIMIT 1",
      [area_id]
    );
    if (areaRows.length === 0) {
      return apiError("VALIDATION_ERROR", "Selected area does not exist or is inactive.", 400);
    }
  }

  const trimmedName = full_name?.trim() || null;
  await pool.query(
    `INSERT INTO student_profiles (id, user_id, full_name, area_id)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), area_id = VALUES(area_id)`,
    [uuidv7(), auth.user.sub, trimmedName, area_id || null]
  );
  if (trimmedName) {
    await pool.query("UPDATE users SET full_name = ? WHERE id = ?", [trimmedName, auth.user.sub]);
  }
  return NextResponse.json({ message: "Student profile saved." });
}
