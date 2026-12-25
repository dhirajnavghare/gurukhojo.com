import { NextResponse } from "next/server";
import { getPublicConfig } from "@/lib/server/config-service";

/**
 * GET /api/v1/capabilities — Public, non-sensitive effective runtime capabilities.
 * Frontend adapts auth forms, features, and OTP controls directly from this response.
 * Never returns secrets, API keys, or internal environment variable names.
 */
export async function GET() {
  const caps = await getPublicConfig();
  return NextResponse.json(caps, {
    headers: {
      "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=60",
    },
  });
}
