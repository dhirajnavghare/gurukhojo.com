import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, isSameOriginRequest, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ notifications: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT id, type, title, body, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
    [auth.user.sub]
  );
  return NextResponse.json({ notifications: rows });
}

export async function PATCH(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "All notifications marked read." });
  }
  await pool.query("UPDATE notifications SET is_read = 1 WHERE user_id = ?", [auth.user.sub]);
  return NextResponse.json({ message: "All notifications marked read." });
}
