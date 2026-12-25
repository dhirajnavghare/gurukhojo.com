import { NextResponse } from "next/server";
import { getMysqlPool, isMysqlConfigured } from "@/lib/db";

export async function GET() {
  if (!isMysqlConfigured()) {
    return NextResponse.json({
      status: "ok",
      backend: "mysql",
      configured: false,
      mode: "demo-fallback",
      message: "Set MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE to enable live MySQL.",
    });
  }

  try {
    const pool = getMysqlPool()!;
    await pool.query("SELECT 1");
    return NextResponse.json({
      status: "ok",
      backend: "mysql",
      configured: true,
      db: "connected",
    });
  } catch (err) {
    console.error("[HEALTH:MYSQL_ERROR]", err instanceof Error ? err.message : err);
    return NextResponse.json(
      {
        status: "error",
        backend: "mysql",
        configured: true,
        db: "unreachable",
        message: "Database connectivity check failed.",
      },
      { status: 503 }
    );
  }
}
