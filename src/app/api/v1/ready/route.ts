import { NextResponse } from "next/server";
import { getMysqlPool, isMysqlConfigured } from "@/lib/db";
import { getAppEnv } from "@/lib/env";
import { cacheStats } from "@/lib/server/cache";
import { isSmtpConfigured } from "@/lib/server/integrations";
import { getApiLatencyStats, getDbLatencyStats, recordDbLatency } from "@/lib/server/metrics";

/**
 * GET /api/v1/ready — Readiness probe (Blueprint §18.5).
 * Returns 200 only when MySQL responds; 503 when DB is unconfigured or unreachable.
 */
export async function GET() {
  const configured = isMysqlConfigured();
  const env = getAppEnv();
  if (!configured) {
    return NextResponse.json(
      {
        status: "degraded",
        env,
        db: "unconfigured",
        smtp_configured: isSmtpConfigured(),
        sms_configured: Boolean(process.env.MSG91_AUTH_KEY),
        clamav_configured: Boolean(process.env.CLAMAV_HOST),
        cache: cacheStats(),
      },
      { status: 503 }
    );
  }
  try {
    const pool = getMysqlPool()!;
    const dbStart = performance.now();
    await pool.query("SELECT 1");
    const dbPingMs = Math.round((performance.now() - dbStart) * 10) / 10;
    recordDbLatency(dbPingMs);
    return NextResponse.json({
      status: "ready",
      env,
      db: "ok",
      db_ping_ms: dbPingMs,
      smtp_configured: isSmtpConfigured(),
      sms_configured: Boolean(process.env.MSG91_AUTH_KEY),
      clamav_configured: Boolean(process.env.CLAMAV_HOST),
      cache: cacheStats(),
      latency: {
        search_api: getApiLatencyStats(),
        db: getDbLatencyStats(),
      },
    });
  } catch (err) {
    console.error("[READY:MYSQL_ERROR]", err instanceof Error ? err.message : err);
    return NextResponse.json({ status: "degraded", env, db: "error" }, { status: 503 });
  }
}
