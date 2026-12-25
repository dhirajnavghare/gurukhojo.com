import { NextRequest, NextResponse } from "next/server";
import { verifyJwt } from "@/lib/server/auth";
import { AGENT_LINK_HEADER, buildHomepageMarkdown } from "@/lib/agent-markdown";
import type { UserRole } from "@/lib/types";

const ROLE_RULES: Array<{ prefix: string; allowed: UserRole[] }> = [
  { prefix: "/admin/verification", allowed: ["MAIN_ADMIN", "STAFF"] },
  { prefix: "/admin/feedback", allowed: ["MAIN_ADMIN", "STAFF"] },
  { prefix: "/admin/leads", allowed: ["MAIN_ADMIN", "STAFF"] },
  { prefix: "/admin", allowed: ["MAIN_ADMIN"] },
  { prefix: "/staff", allowed: ["STAFF", "MAIN_ADMIN"] },
  { prefix: "/agency", allowed: ["AGENCY_ADMIN", "STAFF", "MAIN_ADMIN"] },
  { prefix: "/tutor", allowed: ["TUTOR", "MAIN_ADMIN"] },
  { prefix: "/student", allowed: ["STUDENT", "MAIN_ADMIN"] },
];

/**
 * Next.js 16 route guard (proxy.ts — Node.js runtime).
 * Verifies HS256 JWT signature + expiry AND enforces role-to-portal RBAC.
 * Public pages (/, /search, /tutors/*, /auth, legal pages) remain open.
 * API routes additionally verify live MySQL session revocation.
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Agent-ready homepage: RFC 8288 Link header + Accept: text/markdown negotiation
  if (pathname === "/") {
    const accept = (req.headers.get("accept") || "").toLowerCase();
    if (accept.includes("text/markdown")) {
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
    const res = NextResponse.next();
    res.headers.set("Link", AGENT_LINK_HEADER);
    res.headers.append("Vary", "Accept");
    return res;
  }

  const rule = ROLE_RULES.find(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`)
  );
  if (!rule) {
    return NextResponse.next();
  }

  const token = req.cookies.get("gk_jwt")?.value;
  if (!token) {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/auth";
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  let claims = null;
  try {
    claims = verifyJwt(token);
  } catch {
    claims = null;
  }
  if (!claims) {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/auth";
    loginUrl.searchParams.set("next", pathname);
    const res = NextResponse.redirect(loginUrl);
    res.cookies.set("gk_jwt", "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return res;
  }

  if (!rule.allowed.includes(claims.role)) {
    const homeUrl = req.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.searchParams.set("error", "forbidden");
    return NextResponse.redirect(homeUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/admin/:path*",
    "/staff/:path*",
    "/agency/:path*",
    "/tutor/:path*",
    "/student/:path*",
  ],
};
