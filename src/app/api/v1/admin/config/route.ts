import { NextRequest, NextResponse } from "next/server";
import { apiError, getClientIp, isSameOriginRequest, requireAuth } from "@/lib/server/auth";
import {
  getRuntimeConfig,
  listConfigAuditLogs,
  saveConfigSetting,
} from "@/lib/server/config-service";

/** GET /api/v1/admin/config — Full configuration, provider health (no secrets), warnings & audit history. */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const bundle = await getRuntimeConfig(true);
  const audit = await listConfigAuditLogs(30);

  return NextResponse.json({
    config: bundle.config,
    raw: bundle.raw,
    capabilities: bundle.capabilities,
    audit_logs: audit,
  });
}

/** PUT /api/v1/admin/config — Validate, persist, audit, and immediately reload a setting (no redeploy needed). */
export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { setting_key, setting_value } = (await req.json().catch(() => ({}))) as {
    setting_key?: string;
    setting_value?: unknown;
  };
  if (!setting_key || setting_value === undefined) {
    return apiError("VALIDATION_ERROR", "setting_key and setting_value are required.", 400);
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

  const next = await getRuntimeConfig(true);
  return NextResponse.json({
    setting_key: saved.key,
    old_value: saved.oldValue,
    setting_value: saved.newValue,
    affected_features: saved.affectedFeatures,
    capabilities: next.capabilities,
  });
}
