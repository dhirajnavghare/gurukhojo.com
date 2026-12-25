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
  const { reason } = (await req.json().catch(() => ({}))) as { reason?: string };

  const result = await rejectLeadAndRotate(id, auth.user.sub, reason);
  if (!result.ok) {
    return apiError(result.code || "LEAD_NOT_FOUND", "Could not reject assignment.", 400);
  }
  return NextResponse.json({
    assignment_id: id,
    status: "REJECTED",
    reassigned_to: result.reassignedTo ?? null,
  });
}
