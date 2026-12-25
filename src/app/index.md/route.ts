import { NextResponse } from "next/server";
import { buildHomepageMarkdown, AGENT_LINK_HEADER } from "@/lib/agent-markdown";

export function GET() {
  return new NextResponse(buildHomepageMarkdown(), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Vary": "Accept",
      "Link": AGENT_LINK_HEADER,
      "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
    },
  });
}
