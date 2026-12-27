import { NextRequest, NextResponse } from "next/server";
import { apiError, safeEqual } from "@/lib/server/auth";
import { runBackgroundJob, type JobName } from "@/lib/server/jobs";
import { readBoundedJson } from "@/lib/server/request-guards";

const VALID_JOBS = new Set<JobName>([
  "all",
  "expire_stale_leads",
  "metric_recalculation",
  "inactivity_checker",
  "busy_expiry",
  "otp_cleanup",
  "penalty_reset",
  "cooldown_window_reset",
  "daily_lead_count_reset",
  "waitlist_promotion",
  "pii_retention",
  "audit_archival",
  "notification_retries",
  "redaction_lock_cleanup",
  "session_token_cleanup",
]);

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
  const parsed = await readBoundedJson<{ job?: string }>(req);
  if ("error" in parsed) return parsed.error;
  const { job = "all" } = parsed.data;
  if (typeof job !== "string" || !VALID_JOBS.has(job as JobName)) {
    return apiError("VALIDATION_ERROR", `Unknown job name: ${String(job)}`, 400);
  }
  const result = await runBackgroundJob(job as JobName);
  if (!result.ok && "reason" in result && result.reason === "MYSQL_NOT_CONFIGURED") {
    return NextResponse.json(result, { status: 503 });
  }
  return NextResponse.json(result);
}
