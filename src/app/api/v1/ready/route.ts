import { NextResponse } from "next/server";
import { getMysqlPool, isMysqlConfigured } from "@/lib/db";
import { cacheStats } from "@/lib/server/cache";
import { isSmtpConfigured } from "@/lib/server/integrations";

/**
 * GET /api/v1/ready — Readiness probe (Blueprint §18.5).
 * Returns 200 only when MySQL responds; 503 when DB is unconfigured or unreachable.
 */
export async function GET() {
  const configured = isMysqlConfigured();
  if (!configured) {
    return NextResponse.json(
      {
        status: "degraded",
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
    await pool.query("SELECT 1");
    return NextResponse.json({
      status: "ready",
      db: "ok",
      smtp_configured: isSmtpConfigured(),
      sms_configured: Boolean(process.env.MSG91_AUTH_KEY),
      clamav_configured: Boolean(process.env.CLAMAV_HOST),
      cache: cacheStats(),
    });
  } catch (err) {
    console.error("[READY:MYSQL_ERROR]", err instanceof Error ? err.message : err);
    return NextResponse.json({ status: "degraded", db: "error" }, { status: 503 });
  }
}
