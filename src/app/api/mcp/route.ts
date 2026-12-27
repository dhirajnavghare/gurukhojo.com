import { NextRequest, NextResponse } from "next/server";
import { GET as getSearchData } from "@/app/api/v1/search/data/route";
import { GET as getSearchTutors } from "@/app/api/v1/search/tutors/route";
import { getClientIp } from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { readBoundedJson } from "@/lib/server/request-guards";

const MCP_TOOLS = [
  {
    name: "search_tutors",
    description:
      "Search platform-reviewed local tutors in Nagpur and Amravati. Never exposes phone, email, or exact coordinates.",
    inputSchema: {
      type: "object",
      properties: {
        category_id: { type: "string" },
        board_id: { type: "string" },
        subject_id: { type: "string" },
        level_id: { type: "string" },
        city_id: { type: "string" },
        area_id: { type: "string" },
        q: { type: "string", description: "Keyword or subject shorthand (e.g. Maths, Physics)" },
        mode: { type: "string", enum: ["ONLINE", "OFFLINE", "BOTH"] },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
  },
  {
    name: "get_catalog",
    description:
      "Return the active 4-tier subject hierarchy and serviceable area names (no lat/lng coordinates).",
    inputSchema: { type: "object", properties: {} },
  },
];

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: { name?: string; arguments?: Record<string, unknown> };
}

/**
 * POST /api/mcp — Minimal read-only public MCP endpoint (JSON-RPC 2.0) backing server-card.json.
 * Delegates strictly to existing rate-limited public search endpoints (zero direct PII exposure).
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`mcp:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Rate limit exceeded" } },
      { status: 429 }
    );
  }

  const parsed = await readBoundedJson<JsonRpcRequest>(req, 16 * 1024);
  if ("error" in parsed) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid or oversized JSON-RPC 2.0 request" } },
      { status: parsed.error.status }
    );
  }
  const body = parsed.data;
  if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" } },
      { status: 400 }
    );
  }
  const id = body.id ?? null;

  if (body.method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-03-26",
        serverInfo: { name: "gurukhojo", version: "1.0.0" },
        capabilities: { tools: { listChanged: false } },
      },
    });
  }

  if (body.method === "notifications/initialized") {
    return new NextResponse(null, { status: 202 });
  }

  if (body.method === "ping") {
    return NextResponse.json({ jsonrpc: "2.0", id, result: {} });
  }

  if (body.method === "tools/list") {
    return NextResponse.json({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }

  if (body.method === "tools/call") {
    const toolName = body.params?.name;
    const rawArgs = body.params?.arguments;
    const args =
      rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? rawArgs : {};
    const forwardHeaders = new Headers();
    const fwdFor = req.headers.get("x-forwarded-for");
    const realIp = req.headers.get("x-real-ip");
    const cfIp = req.headers.get("cf-connecting-ip");
    if (fwdFor) forwardHeaders.set("x-forwarded-for", fwdFor);
    if (realIp) forwardHeaders.set("x-real-ip", realIp);
    if (cfIp) forwardHeaders.set("cf-connecting-ip", cfIp);

    if (toolName === "get_catalog") {
      const res = await getSearchData();
      const data = await res.json().catch(() => ({ error: "Catalog unavailable" }));
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data) }],
          isError: !res.ok,
        },
      });
    }

    if (toolName === "search_tutors") {
      const qs = new URLSearchParams();
      if (typeof args.category_id === "string" && args.category_id) qs.set("category_id", args.category_id);
      if (typeof args.board_id === "string" && args.board_id) qs.set("board_id", args.board_id);
      if (typeof args.subject_id === "string" && args.subject_id) qs.set("subject_id", args.subject_id);
      if (typeof args.level_id === "string" && args.level_id) qs.set("level_id", args.level_id);
      if (typeof args.city_id === "string" && args.city_id) qs.set("city_id", args.city_id);
      if (typeof args.area_id === "string" && args.area_id) qs.set("area_id", args.area_id);
      if (typeof args.q === "string" && args.q.trim()) qs.set("q", args.q.trim().slice(0, 80));
      if (typeof args.mode === "string" && ["ONLINE", "OFFLINE", "BOTH"].includes(args.mode)) {
        qs.set("mode", args.mode);
      }
      const lim = Math.min(20, Math.max(1, Math.floor(Number(args.limit) || 10)));
      qs.set("limit", String(lim));
      const subReq = new NextRequest(`http://localhost/api/v1/search/tutors?${qs.toString()}`, {
        headers: forwardHeaders,
      });
      const res = await getSearchTutors(subReq);
      const data = await res.json().catch(() => ({ error: "Search unavailable" }));
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data) }],
          isError: !res.ok,
        },
      });
    }

    return NextResponse.json(
      { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${String(toolName)}` } },
      { status: 404 }
    );
  }

  return NextResponse.json(
    { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${body.method}` } },
    { status: 404 }
  );
}
