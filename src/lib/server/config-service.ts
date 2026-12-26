import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, writeAuditLog } from "@/lib/server/auth";
import { cacheGet, cacheInvalidatePrefix, cacheSet } from "@/lib/server/cache";
import {
  buildConfigFromSettings,
  resolveCapabilities,
  toPublicCapabilities,
  validateSettingChange,
  type AdaptiveConfig,
  type EnvAvailability,
  type FeatureKey,
  type ResolvedCapabilities,
} from "@/lib/config-schema";
import { isSmtpConfigured } from "@/lib/server/integrations";

const CONFIG_CACHE_KEY = "config:runtime:v1";
const CONFIG_TTL_MS = 30_000;

export function detectEnvAvailability(): EnvAvailability {
  return {
    emailSmtp: isSmtpConfigured(),
    smsMsg91: Boolean(process.env.MSG91_AUTH_KEY),
    whatsapp: Boolean(process.env.WHATSAPP_API_TOKEN),
    s3: false, // S3 adapter is not yet implemented in storage.ts; keep local private storage active
    clamav: Boolean(process.env.CLAMAV_HOST),
    captcha: Boolean(process.env.CAPTCHA_SECRET_KEY && process.env.NEXT_PUBLIC_CAPTCHA_SITE_KEY),
    payments: Boolean(process.env.PAYMENT_GATEWAY_KEY_ID && process.env.PAYMENT_GATEWAY_KEY_SECRET),
    analytics: Boolean(process.env.NEXT_PUBLIC_ANALYTICS_ID),
    maps: Boolean(process.env.MAPS_API_KEY),
  };
}

export function invalidateConfigCache(): void {
  cacheInvalidatePrefix("config:");
}

function parseJsonValue(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

let lastKnownGoodBundle: RuntimeConfigBundle | null = null;

export async function getRawSettingsMap(): Promise<{ map: Record<string, unknown>; dbOk: boolean }> {
  const pool = getMysqlPool();
  if (!pool) return { map: {}, dbOk: true };
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT setting_key, setting_value FROM platform_settings"
    );
    const out: Record<string, unknown> = {};
    for (const r of rows) {
      out[String(r.setting_key)] = parseJsonValue(r.setting_value);
    }
    return { map: out, dbOk: true };
  } catch (err) {
    console.error("[CONFIG:READ_ERROR]", err instanceof Error ? err.message : err);
    return { map: {}, dbOk: false };
  }
}

export interface RuntimeConfigBundle {
  raw: Record<string, unknown>;
  config: AdaptiveConfig;
  env: EnvAvailability;
  capabilities: ResolvedCapabilities;
}

export async function getRuntimeConfig(bypassCache = false): Promise<RuntimeConfigBundle> {
  if (!bypassCache) {
    const cached = cacheGet<RuntimeConfigBundle>(CONFIG_CACHE_KEY);
    if (cached) return cached;
  }
  const { map: raw, dbOk } = await getRawSettingsMap();
  if (!dbOk) {
    // Never cache empty defaults on transient DB error — return last-known-good bundle uncached.
    if (lastKnownGoodBundle) return lastKnownGoodBundle;
    const config = buildConfigFromSettings({});
    const env = detectEnvAvailability();
    return { raw: {}, config, env, capabilities: resolveCapabilities(config, env) };
  }
  const config = buildConfigFromSettings(raw);
  const env = detectEnvAvailability();
  const capabilities = resolveCapabilities(config, env);
  const bundle: RuntimeConfigBundle = { raw, config, env, capabilities };
  lastKnownGoodBundle = bundle;
  cacheSet(CONFIG_CACHE_KEY, bundle, CONFIG_TTL_MS);
  return bundle;
}

export async function getPublicConfig() {
  const bundle = await getRuntimeConfig();
  return toPublicCapabilities(bundle.capabilities);
}

/** Enforce a dependency-aware feature flag at API level (returns 503 when disabled). */
export async function requireFeatureEnabled(featureKey: FeatureKey) {
  const bundle = await getRuntimeConfig();
  const state = bundle.capabilities.features[featureKey];
  if (!state.effective) {
    return apiError(
      "FEATURE_DISABLED",
      state.reason || `Feature "${featureKey}" is currently disabled.`,
      503
    );
  }
  return null;
}

export async function saveConfigSetting(params: {
  key: string;
  value: unknown;
  actorId: string;
  ipAddress?: string | null;
}): Promise<
  | { ok: true; key: string; oldValue: unknown; newValue: unknown; affectedFeatures: string[] }
  | { ok: false; status: number; code: string; message: string }
> {
  const pool = getMysqlPool();
  if (!pool) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Database is not configured.",
    };
  }
  const current = await getRuntimeConfig(true);
  const check = validateSettingChange(params.key, params.value, current.env, current.raw);
  if (!check.ok) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_CONFIGURATION",
      message: check.error || "Invalid configuration value.",
    };
  }
  const oldValue = current.raw[params.key] ?? null;

  await pool.query(
    `INSERT INTO platform_settings (setting_key, setting_value, updated_by)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
    [params.key, JSON.stringify(check.normalized), params.actorId]
  );
  invalidateConfigCache();

  await writeAuditLog({
    actorId: params.actorId,
    action: "SETTING_UPDATED",
    entityType: "platform_settings",
    entityId: params.key,
    oldValue: { setting_key: params.key, value: oldValue },
    newValue: { setting_key: params.key, value: check.normalized, affected_features: check.affectedFeatures },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    ok: true,
    key: params.key,
    oldValue,
    newValue: check.normalized,
    affectedFeatures: check.affectedFeatures,
  };
}

export async function rollbackConfigSetting(params: {
  auditLogId: string;
  actorId: string;
  ipAddress?: string | null;
}): Promise<
  | { ok: true; key: string; restoredValue: unknown }
  | { ok: false; status: number; code: string; message: string }
> {
  const pool = getMysqlPool();
  if (!pool) {
    return { ok: false, status: 503, code: "SERVICE_UNAVAILABLE", message: "Database is not configured." };
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, entity_id, old_value
     FROM audit_logs
     WHERE id = ? AND action = 'SETTING_UPDATED' AND entity_type = 'platform_settings'
     LIMIT 1`,
    [params.auditLogId]
  );
  if (rows.length === 0) {
    return { ok: false, status: 404, code: "NOT_FOUND", message: "Configuration change record not found." };
  }
  const oldObj = parseJsonValue(rows[0].old_value) as { setting_key?: string; value?: unknown } | null;
  const key = oldObj?.setting_key || String(rows[0].entity_id || "");
  if (!key || oldObj?.value === null || oldObj?.value === undefined) {
    return {
      ok: false,
      status: 400,
      code: "ROLLBACK_UNAVAILABLE",
      message: "No previous value recorded for this configuration entry.",
    };
  }

  const saved = await saveConfigSetting({
    key,
    value: oldObj.value,
    actorId: params.actorId,
    ipAddress: params.ipAddress ?? null,
  });
  if (!saved.ok) return saved;

  await writeAuditLog({
    actorId: params.actorId,
    action: "SETTING_ROLLED_BACK",
    entityType: "platform_settings",
    entityId: key,
    oldValue: { rollback_from_audit_id: params.auditLogId },
    newValue: { setting_key: key, restored_value: oldObj.value },
    ipAddress: params.ipAddress ?? null,
  });

  return { ok: true, key, restoredValue: oldObj.value };
}

export async function listConfigAuditLogs(limit = 30): Promise<RowDataPacket[]> {
  const pool = getMysqlPool();
  if (!pool) return [];
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT al.id, al.action, al.entity_id, al.old_value, al.new_value, al.created_at,
            u.full_name AS actor_name
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.actor_id
     WHERE al.entity_type = 'platform_settings'
     ORDER BY al.created_at DESC
     LIMIT ?`,
    [Math.min(100, Math.max(1, limit))]
  );
  return rows;
}
