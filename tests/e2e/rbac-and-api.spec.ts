import { test, expect } from "./fixtures";
import { getCookieOptionsForBase, getRoleJwt, QA_BASE_URL } from "./env";

const PROTECTED_PORTALS = [
  "/student",
  "/tutor",
  "/tutor/wizard",
  "/tutor/profile",
  "/tutor/schedule",
  "/agency",
  "/agency/staff",
  "/agency/onboarding",
  "/staff",
  "/admin",
  "/admin/verification",
  "/admin/leads",
  "/admin/governance",
  "/admin/trust-safety",
  "/admin/feedback",
  "/admin/settings",
];

test.describe("Health, Security Headers, RBAC & Read-Only API Contracts", () => {
  test("Health and readiness endpoints respond ok", async ({ request }) => {
    const h = await request.get("/api/health");
    expect(h.status()).toBe(200);
    const hj = await h.json();
    expect(hj.status).toBe("ok");
    expect(hj.db).toBe("connected");

    const r = await request.get("/api/v1/ready");
    expect(r.status()).toBe(200);
    const rj = await r.json();
    expect(rj.status).toBe("ready");
    expect(rj.db).toBe("ok");
  });

  test("Hardened security headers, robots, sitemap, favicon, manifest, and 404", async ({ request }) => {
    const home = await request.get("/");
    expect(home.status()).toBe(200);
    expect(home.headers()["x-content-type-options"]).toBe("nosniff");
    expect(home.headers()["x-frame-options"]).toBe("DENY");
    expect(home.headers()["strict-transport-security"]).toBeTruthy();
    expect(home.headers()["referrer-policy"]).toBeTruthy();
    const csp = home.headers()["content-security-policy"] || "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain("unsafe-eval");
    expect(home.headers()["x-powered-by"]).toBeUndefined();

    for (const p of ["/robots.txt", "/sitemap.xml", "/favicon.ico", "/manifest.json", "/manifest.webmanifest"]) {
      const res = await request.get(p);
      expect(res.status(), `Expected 200 on ${p}`).toBe(200);
    }
    const notFound = await request.get("/qa-definitely-missing-404-route");
    expect(notFound.status()).toBe(404);
  });

  test("Unauthenticated requests to all 16 portal routes redirect to /auth", async ({ request }) => {
    for (const portal of PROTECTED_PORTALS) {
      const res = await request.get(portal, { maxRedirects: 0 });
      expect([302, 307], `Expected redirect on ${portal}`).toContain(res.status());
      expect(res.headers()["location"] || "").toContain("/auth");
    }
  });

  test("Forged and alg=none JWT cookies are rejected on /admin", async ({ request }) => {
    const badRes = await request.get("/admin", {
      maxRedirects: 0,
      headers: { Cookie: "gk_jwt=forged.invalid.token" },
    });
    expect([302, 307]).toContain(badRes.status());
    expect(badRes.headers()["location"] || "").toContain("/auth");

    const b64 = (s: string) => Buffer.from(s).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const h = b64(JSON.stringify({ alg: "none", typ: "JWT" }));
    const p = b64(JSON.stringify({ sub: "qa", role: "MAIN_ADMIN", exp: Math.floor(Date.now() / 1000) + 3600 }));
    const algNoneRes = await request.get("/admin", {
      maxRedirects: 0,
      headers: { Cookie: `gk_jwt=${h}.${p}.` },
    });
    expect([302, 307]).toContain(algNoneRes.status());
    expect(algNoneRes.headers()["location"] || "").toContain("/auth");
  });

  test("Cross-role STUDENT JWT is forbidden on /admin, /staff, /agency, /tutor", async ({ browser }) => {
    const studentJwt = getRoleJwt("STUDENT");
    if (!studentJwt) {
      test.info().annotations.push({
        type: "blocked",
        description: "Missing QA_STUDENT_JWT secret for cross-role redirect verification.",
      });
      test.skip();
      return;
    }

    const ctx = await browser.newContext();
    await ctx.addCookies([getCookieOptionsForBase(studentJwt, QA_BASE_URL)]);
    for (const target of ["/admin", "/staff", "/agency", "/tutor"]) {
      const res = await ctx.request.get(`${QA_BASE_URL}${target}`, { maxRedirects: 0 });
      expect([302, 307], `Expected forbidden redirect on ${target}`).toContain(res.status());
      expect(res.headers()["location"] || "").toContain("error=forbidden");
    }
    await ctx.close();
  });

  test("Protected GET APIs enforce 401 and mutating APIs enforce 403 CSRF origin check", async ({ request }) => {
    const getEndpoints = [
      "/api/v1/auth/session",
      "/api/v1/students/profile",
      "/api/v1/leads",
      "/api/v1/tutor/profile",
      "/api/v1/tutor/leads",
      "/api/v1/tutor/documents",
      "/api/v1/agency/tutors",
      "/api/v1/agency/leads",
      "/api/v1/agency/staff",
      "/api/v1/staff/redaction-queue",
      "/api/v1/admin/kpi",
      "/api/v1/admin/leads",
      "/api/v1/admin/tutors",
      "/api/v1/admin/verification-queue",
      "/api/v1/admin/governance",
      "/api/v1/admin/update-requests",
      "/api/v1/admin/complaints",
      "/api/v1/admin/agencies",
      "/api/v1/admin/staff",
      "/api/v1/admin/blacklist",
      "/api/v1/admin/audit-logs",
      "/api/v1/admin/feedback",
      "/api/v1/admin/settings",
      "/api/v1/admin/privacy-requests",
      "/api/v1/privacy/consents",
      "/api/v1/notifications",
    ];
    for (const ep of getEndpoints) {
      const res = await request.get(ep);
      expect(res.status(), `Expected 401 on GET ${ep}`).toBe(401);
    }

    const csrfEndpoints: Array<[string, string]> = [
      ["POST", "/api/v1/auth/logout"],
      ["POST", "/api/v1/auth/otp/request"],
      ["POST", "/api/v1/leads"],
      ["PUT", "/api/v1/admin/settings"],
      ["POST", "/api/v1/admin/blacklist"],
      ["POST", "/api/v1/admin/complaints/c-1/resolve"],
      ["POST", "/api/v1/privacy/grievances"],
    ];
    for (const [method, ep] of csrfEndpoints) {
      const res = await request.fetch(ep, {
        method,
        headers: { Origin: "https://evil.example.com", "Content-Type": "application/json" },
        data: {},
      });
      expect(res.status(), `Expected 403 CSRF block on ${method} ${ep}`).toBe(403);
    }

    const cronRes = await request.post("/api/v1/cron/run");
    expect(cronRes.status()).toBe(401);
  });

  test("Public search APIs omit coordinates and prevent XSS reflection", async ({ request }) => {
    const metaRes = await request.get("/api/v1/search/data");
    expect(metaRes.status()).toBe(200);
    const metaText = await metaRes.text();
    expect(metaText).not.toContain('"latitude"');
    expect(metaText).not.toContain('"longitude"');

    const xssRes = await request.get("/api/v1/search/tutors?subject_id=%3Cscript%3Ealert(1)%3C/script%3E");
    // Hostinger edge WAF (hcdn) may block <script> queries with 403; app returns 200 JSON safely
    expect([200, 403]).toContain(xssRes.status());
    expect(await xssRes.text()).not.toContain("<script>");
  });
});
