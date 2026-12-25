import { NextRequest, NextResponse } from "next/server";
import { apiError, isSameOriginRequest, requireAuth } from "@/lib/server/auth";
import { acceptLeadAtomic } from "@/lib/server/lead-engine";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;

  const result = await acceptLeadAtomic(id, auth.user.sub);
  if (!result.ok) {
    const status =
      result.code === "LEAD_ALREADY_ACCEPTED" || result.code === "LEAD_ASSIGNMENT_EXPIRED" ? 409 :
      result.code === "MYSQL_NOT_CONFIGURED" ? 503 :
      result.code === "FORBIDDEN" ? 403 :
      result.code === "LEAD_NOT_FOUND" ? 404 : 400;
    return apiError(result.code || "INTERNAL_ERROR", result.message || "Accept failed", status);
  }
  return NextResponse.json({
    assignment_id: id,
    status: "ACCEPTED",
    contact: result.contact,
  });
}
