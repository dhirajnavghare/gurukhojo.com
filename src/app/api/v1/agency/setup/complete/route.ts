import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, isDemoModeAllowed, isSameOriginRequest, requireAuth } from "@/lib/server/auth";
import { isValidGstin } from "@/lib/server/integrations";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { agency_name, contact_person, city_id, gst_number } = (await req.json().catch(() => ({}))) as {
    agency_name?: string;
    contact_person?: string;
    city_id?: string;
    gst_number?: string;
  };
  if (!agency_name || !gst_number || !isValidGstin(gst_number)) {
    return apiError("VALIDATION_ERROR", "Valid agency_name and 15-char GSTIN required (§20.3).", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Agency setup complete (demo)", status: "ACTIVE" });
  }

  await pool.query(
    `UPDATE agency_profiles
     SET agency_name = ?, contact_person = COALESCE(?, contact_person),
         city_id = COALESCE(?, city_id), gst_number = ?, last_active_at = NOW(3)
     WHERE user_id = ?`,
    [agency_name, contact_person ?? null, city_id ?? null, gst_number.toUpperCase(), auth.user.sub]
  );
  await pool.query("UPDATE users SET account_status = 'ACTIVE' WHERE id = ?", [auth.user.sub]);
  return NextResponse.json({ id: uuidv7(), status: "ACTIVE", message: "Agency setup complete." });
}
