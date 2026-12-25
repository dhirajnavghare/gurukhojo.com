import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, isSameOriginRequest, requireAuth } from "@/lib/server/auth";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ account_status: "UNDER_REVIEW", message: "Submitted (demo)" });
  }

  await pool.query("UPDATE users SET account_status = 'UNDER_REVIEW' WHERE id = ?", [auth.user.sub]);
  return NextResponse.json({ account_status: "UNDER_REVIEW", message: "Profile submitted for Admin verification." });
}
