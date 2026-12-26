import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, getClientIp, isDemoModeAllowed, isSameOriginRequest, requireAuth } from "@/lib/server/auth";
import { saveConfigSetting } from "@/lib/server/config-service";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({
      settings: [
        { setting_key: "lead_response_window_minutes", setting_value: 30, description: "Minutes a tutor has to accept or reject an assigned lead" },
        { setting_key: "lead_escalation_hours", setting_value: 4, description: "Hours without acceptance before escalating to Main Admin" },
        { setting_key: "lead_stale_accepted_hours", setting_value: 72, description: "Hours an accepted lead can sit idle before flagging" },
        { setting_key: "tutor_cooldown_hourly_max", setting_value: 3, description: "Max leads offered per 60-minute window" },
        { setting_key: "tutor_cooldown_daily_max", setting_value: 20, description: "Max leads offered per calendar day (IST)" },
        { setting_key: "tutor_inactivity_days", setting_value: 90, description: "Days without login before setting is_inactive = 1" },
        { setting_key: "tutor_busy_max_hours", setting_value: 24, description: "Hours before busy_expiry clears BUSY back to AVAILABLE" },
        { setting_key: "ocr_min_confidence", setting_value: 90, description: "Minimum OCR confidence % before routing to manual redaction" },
        { setting_key: "otp_hourly_limit", setting_value: 5, description: "Max OTP requests per destination per hour" },
        { setting_key: "lead_submit_hourly_limit", setting_value: 3, description: "Max lead submissions per student per hour" },
      ],
      source: "demo",
    });
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT setting_key, setting_value, description, updated_at FROM platform_settings ORDER BY setting_key"
  );
  return NextResponse.json({ settings: rows, source: "mysql" });
}

export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { setting_key, setting_value } = (await req.json().catch(() => ({}))) as {
    setting_key?: string;
    setting_value?: unknown;
  };
  if (!setting_key || setting_value === undefined) {
    return apiError("VALIDATION_ERROR", "setting_key and setting_value required.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ setting_key, setting_value, source: "demo" });
  }

  const saved = await saveConfigSetting({
    key: setting_key,
    value: setting_value,
    actorId: auth.user.sub,
    ipAddress: getClientIp(req),
  });
  if (!saved.ok) {
    return apiError(saved.code, saved.message, saved.status);
  }
  return NextResponse.json({
    setting_key: saved.key,
    setting_value: saved.newValue,
    affected_features: saved.affectedFeatures,
  });
}
