import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool } from "@/lib/db";
import { requireAuth } from "@/lib/server/auth";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) return NextResponse.json({ account_status: "UNDER_REVIEW", message: "Submitted (demo)" });

  await pool.query("UPDATE users SET account_status = 'UNDER_REVIEW' WHERE id = ?", [auth.user.sub]);
  return NextResponse.json({ account_status: "UNDER_REVIEW", message: "Profile submitted for Admin verification." });
}
