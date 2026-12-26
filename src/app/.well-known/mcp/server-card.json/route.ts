import { NextResponse } from "next/server";
import { getSiteUrl } from "@/lib/env";
import { DEFAULT_GITHUB_URL } from "@/lib/agent-markdown";

/**
 * SEP-1649 MCP Server Card published at /.well-known/mcp/server-card.json
 * Advertises the real, read-only public GuruKhojo MCP discovery endpoint at /api/mcp.
 */
export function GET() {
  const siteUrl = getSiteUrl();
  const endpoint = `${siteUrl}/api/mcp`;
  const card = {
    schemaVersion: "1.0",
    name: "gurukhojo",
    title: "GuruKhojo Tutor Discovery",
    version: "1.0.0",
    description:
      "Read-only public tutor discovery service for Nagpur and Amravati, India. Exposes verified tutor catalog search and subject/area listings without exposing personal contact details.",
    websiteUrl: siteUrl,
    documentationUrl: `${siteUrl}/llms.txt`,
    repositoryUrl: DEFAULT_GITHUB_URL,
    endpoint,
    serverInfo: {
      name: "gurukhojo",
      title: "GuruKhojo Tutor Discovery",
      version: "1.0.0",
    },
    transport: {
      type: "streamable-http",
      endpoint,
    },
    remotes: [
      {
        type: "streamable-http",
        url: endpoint,
      },
    ],
    authentication: {
      required: false,
      type: "none",
      note: "Public read-only discovery tools only. Lead submission and account actions require user authentication on the web app.",
    },
    capabilities: {
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
      prompts: { listChanged: false },
    },
    tools: [
      {
        name: "search_tutors",
        description:
          "Search platform-reviewed local tutors by optional category_id, board_id, subject_id, level_id, city_id, area_id, q (keyword/alias), mode (ONLINE/OFFLINE/BOTH), and limit (1-20). Returns zero personal phone/email/GPS fields.",
      },
      {
        name: "get_catalog",
        description:
          "List active subject hierarchy (Category -> Board -> Level -> Subject) and serviceable area names (no raw coordinates).",
      },
    ],
  };

  return NextResponse.json(card, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
