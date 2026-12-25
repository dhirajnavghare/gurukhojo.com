import { NextRequest, NextResponse } from "next/server";
import { apiError, getClientIp, isSameOriginRequest, requireAuth } from "@/lib/server/auth";
import { getRuntimeConfig, rollbackConfigSetting } from "@/lib/server/config-service";

/** POST /api/v1/admin/config/rollback — Restore a setting's prior value from audit_logs. */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { audit_log_id } = (await req.json().catch(() => ({}))) as { audit_log_id?: string };
  if (!audit_log_id || typeof audit_log_id !== "string") {
    return apiError("VALIDATION_ERROR", "audit_log_id is required.", 400);
  }

  const res = await rollbackConfigSetting({
    auditLogId: audit_log_id,
    actorId: auth.user.sub,
    ipAddress: getClientIp(req),
  });
  if (!res.ok) {
    return apiError(res.code, res.message, res.status);
  }

  const next = await getRuntimeConfig(true);
  return NextResponse.json({
    setting_key: res.key,
    restored_value: res.restoredValue,
    capabilities: next.capabilities,
  });
}
