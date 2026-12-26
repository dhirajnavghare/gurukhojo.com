import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool } from "@/lib/db";
import { apiError, isSameOriginRequest, sha256Hex } from "@/lib/server/auth";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin logout request rejected.", 403);
  }
  const authHeader = req.headers.get("authorization");
  const token =
    (authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null) ||
    req.cookies.get("gk_jwt")?.value;

  const pool = getMysqlPool();
  if (pool && token) {
    try {
      await pool.query(
        "UPDATE sessions SET revoked_at = NOW(3) WHERE token_hash = ? AND revoked_at IS NULL",
        [sha256Hex(token)]
      );
    } catch (err) {
      console.error("[AUTH:LOGOUT_REVOKE_ERROR]", err instanceof Error ? err.message : err);
    }
  }

  const res = NextResponse.json({ message: "Logged out successfully." });
  res.cookies.set("gk_jwt", "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
