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
    "SELECT id, full_name, area_id, updated_at FROM student_profiles WHERE user_id = ? LIMIT 1",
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
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Saved (demo)", full_name, area_id });
  }

  await pool.query(
    `INSERT INTO student_profiles (id, user_id, full_name, area_id)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), area_id = VALUES(area_id)`,
    [uuidv7(), auth.user.sub, full_name ?? null, area_id ?? null]
  );
  return NextResponse.json({ message: "Student profile saved." });
}
