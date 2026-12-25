import { NextRequest, NextResponse } from "next/server";
import { apiError, isSameOriginRequest, requireAuth } from "@/lib/server/auth";
import { testProviderHealth } from "@/lib/server/providers";
import type { ProviderKey } from "@/lib/config-schema";

const VALID_PROVIDERS = new Set<ProviderKey>([
  "email",
  "sms",
  "whatsapp",
  "storage",
  "clamav",
  "captcha",
  "payments",
  "analytics",
  "maps",
]);

/** POST /api/v1/admin/providers/test — Safe connectivity/config probe (never leaks secrets). */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { provider } = (await req.json().catch(() => ({}))) as { provider?: string };
  if (!provider || !VALID_PROVIDERS.has(provider as ProviderKey)) {
    return apiError("VALIDATION_ERROR", "Valid provider key required.", 400);
  }

  const result = await testProviderHealth(provider as ProviderKey);
  return NextResponse.json(result, { status: 200 });
}
