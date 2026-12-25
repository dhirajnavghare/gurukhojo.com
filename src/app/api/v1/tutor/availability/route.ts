import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, isSameOriginRequest, requireAuth } from "@/lib/server/auth";
import { cacheInvalidatePrefix } from "@/lib/server/cache";

export async function PATCH(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const { availability } = (await req.json().catch(() => ({}))) as { availability?: string };
  if (availability !== "AVAILABLE" && availability !== "BUSY") {
    return apiError("VALIDATION_ERROR", "availability must be AVAILABLE or BUSY.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ availability, message: "Updated (demo)" });
  }

  await pool.query(
    `UPDATE tutor_profiles
     SET availability_status = ?,
         busy_since = IF(? = 'BUSY', NOW(3), NULL)
     WHERE user_id = ?`,
    [availability, availability, auth.user.sub]
  );
  cacheInvalidatePrefix("search:tutors:");
  return NextResponse.json({ availability, message: "Availability updated." });
}
