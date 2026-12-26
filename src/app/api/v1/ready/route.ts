import { NextResponse } from "next/server";
import { getMysqlPool, isMysqlConfigured } from "@/lib/db";
import { getAppEnv } from "@/lib/env";
import { recordDbLatency } from "@/lib/server/metrics";

/**
 * GET /api/v1/ready — Readiness probe (Blueprint §18.5).
 * Returns minimal non-sensitive status (200 only when MySQL responds; 503 otherwise).
 * Provider config flags & metrics live exclusively on authenticated /api/v1/admin/kpi.
 */
export async function GET() {
  const configured = isMysqlConfigured();
  const env = getAppEnv();
  const buildSha = process.env.BUILD_SHA?.trim() || null;
  if (!configured) {
    return NextResponse.json(
      {
        status: "degraded",
        env,
        db: "unconfigured",
        ...(buildSha ? { build_sha: buildSha } : {}),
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
      ...(buildSha ? { build_sha: buildSha } : {}),
    });
  } catch (err) {
    console.error("[READY:MYSQL_ERROR]", err instanceof Error ? err.message : err);
    return NextResponse.json({ status: "degraded", env, db: "error" }, { status: 503 });
  }
}
