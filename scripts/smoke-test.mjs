#!/usr/bin/env node
/**
 * Comprehensive live API, RBAC, CSRF, Validation, SEO, & Security-Header suite.
 * Usage:
 *   BASE_URL=http://localhost:3000 npm run test:smoke
 *   BASE_URL=https://gurukhojo.com npm run test:smoke
 */

import assert from "node:assert/strict";

const BASE = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
let passed = 0;

async function check(label, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${label}`);
  } catch (err) {
    console.error(`  [FAIL] ${label}: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  }
}

async function main() {
  console.log(`Running full live test suite against ${BASE}\n`);

  // 1. Public & SEO routes (must return 200 without login)
  const pages = [
    "/",
    "/about",
    "/search",
    "/auth",
    "/privacy",
    "/terms",
    "/disclaimer",
    "/acceptable-use",
    "/intellectual-property",
    "/contact",
    "/data-rights",
    "/robots.txt",
    "/sitemap.xml",
    "/favicon.ico",
    "/manifest.json",
    "/manifest.webmanifest",
  ];

  for (const p of pages) {
    await check(`GET ${p} -> 200`, async () => {
      const res = await fetch(`${BASE}${p}`);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}`);
    });
  }

  // 1b. Protected portal routes (must redirect unauthenticated AND forged cookies to /auth)
  const protectedPages = [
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

  for (const p of protectedPages) {
    await check(`GET ${p} redirects unauthenticated -> /auth`, async () => {
      const res = await fetch(`${BASE}${p}`, { redirect: "manual" });
      assert.ok(res.status === 307 || res.status === 302, `Expected redirect on ${p}, got ${res.status}`);
      assert.ok((res.headers.get("location") || "").startsWith("/auth"), `Expected redirect to /auth`);
    });
  }

  await check("GET /admin rejects forged gk_jwt cookie -> /auth", async () => {
    const res = await fetch(`${BASE}/admin`, {
      redirect: "manual",
      headers: { Cookie: "gk_jwt=forged.invalid.token" },
    });
    assert.ok(res.status === 307 || res.status === 302);
    assert.ok((res.headers.get("location") || "").startsWith("/auth"));
  });

  // 2. Security Headers (production CSP must NOT allow unsafe-eval)
  await check("Security headers hardened on /", async () => {
    const res = await fetch(`${BASE}/`);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.ok(res.headers.get("referrer-policy"));
    assert.ok(res.headers.get("strict-transport-security"));
    const csp = res.headers.get("content-security-policy") || "";
    assert.ok(csp.includes("default-src 'self'"));
    assert.equal(csp.includes("unsafe-eval"), false, "Production CSP must not contain unsafe-eval");
    assert.equal(res.headers.get("x-powered-by"), null);
  });

  // 3. Custom 404 handling
  await check("Unknown route returns HTTP 404", async () => {
    const res = await fetch(`${BASE}/does-not-exist-404-check`);
    assert.equal(res.status, 404);
  });

  // 4. Health & Public Search API integrity
  await check("GET /api/health returns valid JSON", async () => {
    const res = await fetch(`${BASE}/api/health`);
    assert.ok(res.status === 200 || res.status === 503);
    const json = await res.json();
    assert.equal(json.backend, "mysql");
  });

  const expectNoDb = process.env.EXPECT_NO_DB === "true";

  if (expectNoDb) {
    await check("GET /api/v1/search/data fails closed without DB -> 503", async () => {
      const res = await fetch(`${BASE}/api/v1/search/data`);
      assert.equal(res.status, 503);
      const json = await res.json();
      assert.equal(json.error_code, "SERVICE_UNAVAILABLE");
    });

    await check("GET /api/v1/search/tutors fails closed without DB -> 503", async () => {
      const res = await fetch(`${BASE}/api/v1/search/tutors`);
      assert.equal(res.status, 503);
      const json = await res.json();
      assert.equal(json.error_code, "SERVICE_UNAVAILABLE");
    });

    await check("GET /api/v1/search/tutors/unknown-id fails closed without DB -> 503", async () => {
      const res = await fetch(`${BASE}/api/v1/search/tutors/nonexistent-tutor-xyz`);
      assert.equal(res.status, 503);
      const json = await res.json();
      assert.equal(json.error_code, "SERVICE_UNAVAILABLE");
    });

    await check("XSS probe on search query fails closed and never reflects raw script tag", async () => {
      const res = await fetch(`${BASE}/api/v1/search/tutors?subject_id=%3Cscript%3Ealert(1)%3C/script%3E`);
      assert.equal(res.status, 503);
      const body = await res.text();
      assert.equal(body.includes("<script>"), false);
    });
  } else {
    await check("GET /api/v1/search/data omits latitude/longitude", async () => {
      const res = await fetch(`${BASE}/api/v1/search/data`);
      assert.equal(res.status, 200);
      const text = await res.text();
      assert.equal(text.includes('"latitude"'), false);
      assert.equal(text.includes('"longitude"'), false);
    });

    await check("GET /api/v1/search/tutors returns descending composite_score", async () => {
      const res = await fetch(`${BASE}/api/v1/search/tutors`);
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.ok(Array.isArray(json.tutors));
      for (let i = 1; i < json.tutors.length; i++) {
        assert.ok(json.tutors[i - 1].composite_score >= json.tutors[i].composite_score);
      }
    });

    await check("GET /api/v1/search/tutors/unknown-id -> 404", async () => {
      const res = await fetch(`${BASE}/api/v1/search/tutors/nonexistent-tutor-xyz`);
      assert.equal(res.status, 404);
    });

    // 5. XSS safety check on query params
    await check("XSS probe on search query never reflects raw script tag", async () => {
      const res = await fetch(`${BASE}/api/v1/search/tutors?subject_id=%3Cscript%3Ealert(1)%3C/script%3E`);
      assert.equal(res.status, 200);
      const body = await res.text();
      assert.equal(body.includes("<script>"), false);
    });
  }

  // 6. Auth/RBAC enforcement (all protected endpoints MUST return 401)
  const protectedGets = [
    "/api/v1/auth/session",
    "/api/v1/admin/kpi",
    "/api/v1/admin/leads",
    "/api/v1/admin/settings",
    "/api/v1/admin/config",
    "/api/v1/admin/blacklist",
    "/api/v1/admin/audit-logs",
    "/api/v1/admin/verification-queue",
    "/api/v1/admin/governance",
    "/api/v1/admin/feedback",
    "/api/v1/staff/redaction-queue",
    "/api/v1/agency/tutors",
    "/api/v1/agency/leads",
    "/api/v1/tutor/profile",
    "/api/v1/tutor/leads",
    "/api/v1/tutor/documents",
    "/api/v1/students/profile",
    "/api/v1/notifications",
    "/api/v1/leads",
    "/api/v1/leads/some-lead-id",
    "/api/v1/admin/tutors",
    "/api/v1/admin/students",
    "/api/v1/admin/complaints",
    "/api/v1/admin/update-requests",
    "/api/v1/admin/areas",
    "/api/v1/admin/agencies",
    "/api/v1/admin/staff",
    "/api/v1/admin/privacy-requests",
    "/api/v1/agency/staff",
    "/api/v1/agency/complaints",
    "/api/v1/tutor/documents/doc-1/download",
    "/api/v1/privacy/consents",
  ];
  for (const endpoint of protectedGets) {
    await check(`GET ${endpoint} rejects unauthenticated -> 401`, async () => {
      const res = await fetch(`${BASE}${endpoint}`);
      assert.equal(res.status, 401, `Expected 401 on ${endpoint}, got ${res.status}`);
    });
  }

  await check("GET /api/v1/ready returns valid JSON (200 or 503)", async () => {
    const res = await fetch(`${BASE}/api/v1/ready`);
    assert.ok(res.status === 200 || res.status === 503);
    const json = await res.json();
    assert.ok(json.status === "ready" || json.status === "degraded");
  });

  await check("GET /api/v1/capabilities returns non-sensitive adaptive flags", async () => {
    const res = await fetch(`${BASE}/api/v1/capabilities`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.equal(text.includes("SMTP_PASSWORD"), false);
    assert.equal(text.includes("MSG91_AUTH_KEY"), false);
    const json = JSON.parse(text);
    assert.ok(["EMAIL_ONLY", "SMS_ONLY", "EITHER", "BOTH", "DISABLED"].includes(json.auth_mode));
    assert.ok(typeof json.features === "object" && json.features !== null);
  });

  await check("POST /api/v1/cron/run rejects missing CRON_SECRET -> 401", async () => {
    const res = await fetch(`${BASE}/api/v1/cron/run`, { method: "POST" });
    assert.equal(res.status, 401);
  });

  // 7. CSRF cross-origin rejection checks
  for (const [method, endpoint] of [
    ["POST", "/api/v1/auth/logout"],
    ["POST", "/api/v1/auth/otp/request"],
    ["POST", "/api/v1/auth/otp/verify"],
    ["POST", "/api/v1/auth/password/login"],
    ["POST", "/api/v1/auth/password/set"],
    ["POST", "/api/v1/auth/password/forgot"],
    ["POST", "/api/v1/auth/password/reset"],
    ["POST", "/api/v1/leads"],
    ["DELETE", "/api/v1/leads/some-lead-id"],
    ["PATCH", "/api/v1/leads/some-lead-id/status"],
    ["PUT", "/api/v1/admin/settings"],
    ["PUT", "/api/v1/admin/config"],
    ["POST", "/api/v1/admin/config/rollback"],
    ["POST", "/api/v1/admin/providers/test"],
    ["POST", "/api/v1/admin/blacklist"],
    ["POST", "/api/v1/admin/areas"],
    ["POST", "/api/v1/admin/subjects"],
    ["POST", "/api/v1/admin/agencies"],
    ["POST", "/api/v1/admin/agencies/ag-1"],
    ["POST", "/api/v1/admin/staff"],
    ["POST", "/api/v1/admin/tutors/t-1/suspend"],
    ["POST", "/api/v1/admin/tutors/t-1/verify"],
    ["POST", "/api/v1/admin/leads/l-1/reassign"],
    ["POST", "/api/v1/admin/update-requests/u-1/approve"],
    ["POST", "/api/v1/admin/complaints/c-1/resolve"],
    ["POST", "/api/v1/admin/privacy-requests/p-1/resolve"],
    ["POST", "/api/v1/agency/staff"],
    ["POST", "/api/v1/agency/tutors"],
    ["POST", "/api/v1/agency/setup/complete"],
    ["POST", "/api/v1/lead-assignments/la-1/accept"],
    ["POST", "/api/v1/lead-assignments/la-1/reject"],
    ["POST", "/api/v1/staff/documents/doc-1"],
    ["PATCH", "/api/v1/tutor/availability"],
    ["PUT", "/api/v1/tutor/busy-slots"],
    ["POST", "/api/v1/tutor/subjects/request"],
    ["POST", "/api/v1/tutor/submit-for-verification"],
    ["POST", "/api/v1/tutor/update-request"],
    ["PATCH", "/api/v1/admin/users/u-1"],
    ["DELETE", "/api/v1/admin/users/u-1"],
    ["POST", "/api/v1/tutors"],
    ["POST", "/api/v1/tutor/complaints"],
    ["POST", "/api/v1/tutor/leads/l-1/flag"],
    ["POST", "/api/v1/complaints"],
    ["POST", "/api/v1/privacy/grievances"],
    ["DELETE", "/api/v1/admin/agencies/ag-1"],
    ["PUT", "/api/v1/admin/agencies"],
    ["DELETE", "/api/v1/admin/blacklist"],
    ["PATCH", "/api/v1/admin/feedback"],
    ["POST", "/api/v1/admin/governance"],
    ["POST", "/api/v1/admin/leads"],
    ["PUT", "/api/v1/admin/staff"],
    ["PUT", "/api/v1/agency/tutors"],
    ["PATCH", "/api/v1/notifications"],
    ["PUT", "/api/v1/students/profile"],
    ["POST", "/api/v1/tutor/documents"],
    ["PUT", "/api/v1/tutor/profile"],
  ]) {
    await check(`${method} ${endpoint} rejects cross-origin -> 403`, async () => {
      const res = await fetch(`${BASE}${endpoint}`, {
        method,
        headers: { Origin: "https://evil.example.com", "Content-Type": "application/json" },
        body: "{}",
      });
      assert.equal(res.status, 403, `Expected 403, got ${res.status}`);
    });
  }

  await check("POST /api/mcp ping -> 200, initialized -> 202, invalid -> 400", async () => {
    const ping = await fetch(`${BASE}/api/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });
    assert.equal(ping.status, 200);
    const notif = await fetch(`${BASE}/api/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    assert.equal(notif.status, 202);
    const bad = await fetch(`${BASE}/api/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(bad.status, 400);
  });

  await check("POST /api/v1/auth/password/login rejects Sec-Fetch-Site: cross-site -> 403", async () => {
    const res = await fetch(`${BASE}/api/v1/auth/password/login`, {
      method: "POST",
      headers: { "Sec-Fetch-Site": "cross-site", "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(res.status, 403);
  });

  await check("GET /admin rejects alg=none forged JWT -> /auth", async () => {
    const b64 = (s) => Buffer.from(s).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const h = b64(JSON.stringify({ alg: "none", typ: "JWT" }));
    const p = b64(JSON.stringify({ sub: "admin-1", role: "MAIN_ADMIN", mobile_hash: "x", jti: "sess-1", iat: Math.floor(Date.now()/1000), exp: Math.floor(Date.now()/1000) + 3600 }));
    const res = await fetch(`${BASE}/admin`, {
      redirect: "manual",
      headers: { Cookie: `gk_jwt=${h}.${p}.` },
    });
    assert.ok(res.status === 307 || res.status === 302, `Expected redirect, got ${res.status}`);
    assert.ok((res.headers.get("location") || "").startsWith("/auth"), `Expected /auth redirect, got ${res.headers.get("location")}`);
  });

  await check("GET /admin blocks valid STUDENT JWT cookie -> /?error=forbidden", async () => {
    const crypto = await import("node:crypto");
    const secret = process.env.SMOKE_JWT_SECRET;
    if (!secret) throw new Error("SMOKE_JWT_SECRET not set — skipping would hide RBAC regressions");
    const b64 = (s) => Buffer.from(s).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const h = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const p = b64(JSON.stringify({ sub: "stu-1", role: "STUDENT", mobile_hash: "x", jti: "sess-1", iat: Math.floor(Date.now()/1000), exp: Math.floor(Date.now()/1000) + 3600 }));
    const sig = b64(crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest());
    const res = await fetch(`${BASE}/admin`, {
      redirect: "manual",
      headers: { Cookie: `gk_jwt=${h}.${p}.${sig}` },
    });
    assert.ok(res.status === 307 || res.status === 302, `Expected redirect, got ${res.status}`);
    assert.ok((res.headers.get("location") || "").includes("error=forbidden"), `Expected error=forbidden redirect, got ${res.headers.get("location")}`);
  });

  // 8. Input validation & DPDP consent checks (adaptive to active auth channels)
  const capsRes = await fetch(`${BASE}/api/v1/capabilities`);
  const caps = capsRes.ok
    ? await capsRes.json()
    : {
        auth_mode: "SMS_ONLY",
        email_auth_enabled: false,
        sms_auth_enabled: true,
        otp_length: 6,
        features: { lead_generation: true },
      };
  const useEmailForValidation = Boolean(caps.email_auth_enabled && !caps.sms_auth_enabled);
  const sampleOtp = "1".repeat(Math.min(8, Math.max(4, Number(caps.otp_length) || 6)));
  const expectDisabled = process.env.EXPECT_AUTH_DISABLED === "true";

  if (expectDisabled) {
    await check("Capabilities report auth_mode=DISABLED when EXPECT_AUTH_DISABLED=true", async () => {
      assert.equal(caps.auth_mode, "DISABLED", `Expected DISABLED, got ${caps.auth_mode}`);
    });
    await check("POST /api/v1/auth/otp/request fails closed when disabled -> 503", async () => {
      const res = await fetch(`${BASE}/api/v1/auth/otp/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile: "9876543210", purpose: "LEAD_SUBMIT" }),
      });
      assert.equal(res.status, 503);
    });
    await check("POST /api/v1/auth/otp/verify fails closed when disabled -> 503", async () => {
      const res = await fetch(`${BASE}/api/v1/auth/otp/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobile: "9876543210",
          otp_code: sampleOtp,
          purpose: "LEAD_SUBMIT",
          consent_accepted: true,
          declared_age: 15,
        }),
      });
      assert.equal(res.status, 503);
    });
    await check("POST /api/v1/leads validates JWT first -> 401", async () => {
      const res = await fetch(`${BASE}/api/v1/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent_accepted: false }),
      });
      assert.equal(res.status, 401);
    });
  } else {
    await check(
      useEmailForValidation
        ? "POST /api/v1/auth/otp/request rejects invalid email -> 400"
        : "POST /api/v1/auth/otp/request rejects invalid mobile -> 400",
      async () => {
        const res = await fetch(`${BASE}/api/v1/auth/otp/request`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            useEmailForValidation
              ? { email: "not-an-email", channel: "EMAIL", purpose: "LEAD_SUBMIT" }
              : { mobile: "12345", channel: "SMS", purpose: "LEAD_SUBMIT" }
          ),
        });
        assert.equal(res.status, 400);
      }
    );

    await check("POST /api/v1/auth/otp/verify enforces PARENTAL_CONSENT for minors -> 400", async () => {
      const res = await fetch(`${BASE}/api/v1/auth/otp/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          useEmailForValidation
            ? {
                email: "minor@example.com",
                channel: "EMAIL",
                otp_code: sampleOtp,
                purpose: "LEAD_SUBMIT",
                consent_accepted: true,
                declared_age: 15,
              }
            : {
                mobile: "9876543210",
                channel: "SMS",
                otp_code: sampleOtp,
                purpose: "LEAD_SUBMIT",
                consent_accepted: true,
                declared_age: 15,
              }
        ),
      });
      assert.equal(res.status, 400);
      const json = await res.json();
      assert.equal(json.error_code, "PARENTAL_CONSENT_REQUIRED");
    });

    await check("POST /api/v1/leads validates JWT first -> 401", async () => {
      const res = await fetch(`${BASE}/api/v1/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent_accepted: false }),
      });
      assert.equal(res.status, 401);
      const json = await res.json();
      assert.equal(json.error_code, "UNAUTHORIZED");
    });
  }

  await check("POST /api/v1/privacy/unknown-type -> 404", async () => {
    const res = await fetch(`${BASE}/api/v1/privacy/unknown-type`, { method: "POST" });
    assert.equal(res.status, 404);
  });

  await check("POST /api/v1/privacy/access-requests requires auth -> 401", async () => {
    const res = await fetch(`${BASE}/api/v1/privacy/access-requests`, { method: "POST" });
    assert.equal(res.status, 401);
  });

  await check("POST /api/v1/privacy/erasure-requests requires auth -> 401", async () => {
    const res = await fetch(`${BASE}/api/v1/privacy/erasure-requests`, { method: "POST" });
    assert.equal(res.status, 401);
  });

  await check("Public /data-rights never leaks mock consent records", async () => {
    const html = await (await fetch(`${BASE}/data-rights`)).text();
    assert.equal(html.includes("LEAD_SUBMIT_PROCESSING"), false);
    assert.equal(html.includes("consent_logs"), false);
  });

  await check("SEO: inner pages have unique canonicals and no duplicated brand title", async () => {
    const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(BASE);
    const canonicalOrigin = (process.env.CANONICAL_ORIGIN || (isLocal ? "https://gurukhojo.com" : BASE)).replace(/\/$/, "");
    for (const route of ["/", "/about", "/privacy", "/terms", "/disclaimer", "/acceptable-use", "/intellectual-property", "/search", "/auth", "/data-rights", "/contact"]) {
      const html = await (await fetch(`${BASE}${route}`)).text();
      assert.equal(html.includes("GuruKhojo | GuruKhojo"), false, `Duplicate brand in title on ${route}`);
      const expectedCanonical = route === "/" ? `${canonicalOrigin}` : `${canonicalOrigin}${route}`;
      assert.ok(
        html.includes(`rel="canonical" href="${expectedCanonical}"`) ||
          (route === "/" && html.includes(`rel="canonical" href="${canonicalOrigin}/"`)),
        `Expected canonical ${expectedCanonical} for ${route}`
      );
    }
  });

  if (process.exitCode) {
    console.error(`\nTest suite finished with failures (${passed} passed).`);
  } else {
    console.log(`\nALL ${passed} LIVE CHECKS PASSED.`);
  }
}

main();
