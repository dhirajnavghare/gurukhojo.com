import { NextRequest, NextResponse } from "next/server";
import { apiError, isSameOriginRequest, requireAuth } from "@/lib/server/auth";
import { rejectLeadAndRotate } from "@/lib/server/lead-engine";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const { reason } = (await req.json().catch(() => ({}))) as { reason?: unknown };
  const cleanReason =
    typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 500) : undefined;

  const result = await rejectLeadAndRotate(id, auth.user.sub, cleanReason);
  if (!result.ok) {
    const status =
      result.code === "MYSQL_NOT_CONFIGURED" ? 503 :
      result.code === "FORBIDDEN" ? 403 :
      result.code === "LEAD_ALREADY_CLOSED" ? 409 :
      result.code === "LEAD_NOT_FOUND" ? 404 : 400;
    return apiError(result.code || "LEAD_NOT_FOUND", "Could not reject assignment.", status);
  }
  return NextResponse.json({
    assignment_id: id,
    status: "REJECTED",
    reassigned_to: result.reassignedTo ?? null,
  });
}
