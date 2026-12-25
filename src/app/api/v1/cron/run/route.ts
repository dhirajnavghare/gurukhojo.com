import { NextRequest, NextResponse } from "next/server";
import { apiError, safeEqual } from "@/lib/server/auth";
import { runBackgroundJob, type JobName } from "@/lib/server/jobs";

/**
 * POST /api/v1/cron/run
 * Replaces Apalis background workers on Hostinger via hPanel Cron Jobs.
 * Protect with CRON_SECRET header: Authorization: Bearer <CRON_SECRET>
 * Uses constant-time comparison to prevent timing side-channel attacks.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") || "";
  const expected = secret ? `Bearer ${secret}` : "";
  if (!secret || !safeEqual(header, expected)) {
    return apiError("UNAUTHORIZED", "Valid CRON_SECRET bearer token required.", 401);
  }
  const { job = "all" } = (await req.json().catch(() => ({}))) as { job?: JobName };
  const result = await runBackgroundJob(job);
  return NextResponse.json(result);
}
