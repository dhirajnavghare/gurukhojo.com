import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getAuthUser,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
} from "@/lib/server/auth";
import { notifyMainAdmins } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { readBoundedJson } from "@/lib/server/request-guards";

const MAP: Record<string, "ACCESS" | "ERASURE" | "GRIEVANCE"> = {
  "access-requests": "ACCESS",
  "erasure-requests": "ERASURE",
  grievances: "GRIEVANCE",
};

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ type: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const { type } = await context.params;
  const reqType = MAP[type];
  if (!reqType) return apiError("NOT_FOUND", "Unknown privacy request type.", 404);

  const ip = getClientIp(req) ?? "unknown";
  const ipLimit = checkRateLimit(`privacy_ip:${ip}`, 10, 60 * 60_000);
  if (!ipLimit.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", "Too many privacy requests. Please try later.", 429);
  }

  const user = await getAuthUser(req);
  // Require verified session for account access/erasure requests; grievances stay open with rate limiting.
  if ((reqType === "ACCESS" || reqType === "ERASURE") && !user) {
    return apiError(
      "UNAUTHORIZED",
      "Please sign in before submitting an account access or erasure request.",
      401
    );
  }
  const parsed = await readBoundedJson<{ details?: string }>(req);
  if ("error" in parsed) return parsed.error;
  const { details } = parsed.data;
  if (details !== undefined && (typeof details !== "string" || details.length > 2000)) {
    return apiError("VALIDATION_ERROR", "details must be a string up to 2000 characters.", 400);
  }
  const id = uuidv7();
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id, request_type: reqType, status: "OPEN", source: "demo" }, { status: 201 });
  }
  await pool.query(
    "INSERT INTO privacy_requests (id, user_id, request_type, details, status) VALUES (?, ?, ?, ?, 'OPEN')",
    [id, user?.sub ?? null, reqType, details ? redactAadhaarDigits(details) : null]
  );
  await notifyMainAdmins(
    pool,
    `New DPDP ${reqType} Request`,
    `A ${reqType} privacy request (${id}) was submitted and awaits review.`,
    { privacy_request_id: id, request_type: reqType }
  );
  return NextResponse.json({ id, request_type: reqType, status: "OPEN" }, { status: 201 });
}
