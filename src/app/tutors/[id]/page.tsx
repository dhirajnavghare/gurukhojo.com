import type { Metadata } from "next";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { MOCK_TUTORS } from "@/lib/mock-data";
import { isMockFallbackAllowed } from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { buildPageMetadata } from "@/lib/seo";
import { TutorProfileClient } from "./TutorProfileClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const path = `/tutors/${encodeURIComponent(id)}`;
  const fallback = buildPageMetadata({
    title: "Verified Tutor Profile",
    description:
      "View a platform-reviewed local tutor profile, subjects, classes, and service areas on GuruKhojo.",
    path,
    ogTitle: "Verified Tutor Profile | GuruKhojo",
  });

  try {
    const runtime = await getRuntimeConfig();
    if (!runtime.capabilities.features.guest_browsing.effective) {
      return fallback;
    }
    const pool = getMysqlPool();
    if (!pool) {
      if (!isMockFallbackAllowed()) return fallback;
      const mock = MOCK_TUTORS.find((t) => t.id === id);
      if (!mock) return fallback;
      return buildPageMetadata({
        title: `${mock.full_name} — ${mock.stream} Tutor`,
        description: `Verified ${mock.stream} tutor with ${mock.years_experience} years experience on GuruKhojo.`,
        path,
        ogTitle: `${mock.full_name} | GuruKhojo`,
      });
    }
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT u.full_name, tp.stream, tp.years_experience
       FROM tutor_profiles tp
       JOIN users u ON u.id = tp.user_id
       WHERE tp.id = ? AND tp.is_verified = 1 AND u.account_status = 'ACTIVE'
         AND tp.deleted_at IS NULL AND u.deleted_at IS NULL
       LIMIT 1`,
      [id]
    );
    if (rows.length === 0) return fallback;
    const name = String(rows[0].full_name || "Verified Tutor");
    const stream = String(rows[0].stream || "Local");
    const yrs = Number(rows[0].years_experience ?? 0);
    return buildPageMetadata({
      title: `${name} — ${stream} Tutor`,
      description: `Verified ${stream} tutor with ${yrs} years experience on GuruKhojo. Contact stays private until accepted.`,
      path,
      ogTitle: `${name} | GuruKhojo`,
    });
  } catch {
    return fallback;
  }
}

export default async function TutorProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TutorProfileClient initialId={id} />;
}
