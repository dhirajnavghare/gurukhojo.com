import { test, expect, assertNoHorizontalOverflow } from "./fixtures";

test.describe("PUBLIC — Read-Only UI, Flows, Validation & Responsive Layouts", () => {
  test("Homepage renders dual hero, zero demo text, interactive tabs/FAQ, and inline search @route:/", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/GuruKhojo/i);
    await expect(page.getByRole("heading", { name: /Find the Right Tutor/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /I'm looking for a tutor/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /I'm a tutor/i })).toBeVisible();

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/Demo Mode|Preview Mode Data|123456/i);

    await assertNoHorizontalOverflow(page);

    // Toggle "How GuruKhojo Works" tab -> verify Tutor journey content updates
    await page.getByRole("button", { name: "For Tutors", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Register with One-Time Code/i })).toBeVisible();
    await page.getByRole("button", { name: /For Students & Parents/i }).click();
    await expect(page.getByRole("heading", { name: /Browse Anonymously/i })).toBeVisible();

    // Toggle FAQ accordion -> verify answer expands/collapses
    const faqBtn = page.getByRole("button", { name: /When is my contact information shared/i });
    await faqBtn.click();
    await expect(faqBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(/revealed only after that tutor formally accepts/i)).toBeVisible();

    // Hero inline search -> verify navigation & query param preservation + back/refresh
    await page.locator("#hero-subject").fill("Physics");
    await page.getByRole("button", { name: /Find Tutors/i }).click();
    await expect(page).toHaveURL(/\/search\?.*q=.*Physics/);
    await expect(page.getByLabel("Search tutors by keyword")).toHaveValue(/Physics/);

    await page.reload();
    await expect(page.getByLabel("Search tutors by keyword")).toHaveValue(/Physics/);
    await page.goBack();
    await expect(page.getByRole("heading", { name: /Find the Right Tutor/i })).toBeVisible();
  });

  test("About page renders clearly without overflow @route:/about", async ({ page }) => {
    await page.goto("/about");
    await expect(page.getByRole("heading", { name: /About GuruKhojo/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("Homepage mobile menu and theme switch persist across reload", async ({ page }, testInfo) => {
    await page.goto("/");
    const themeBtn = page.getByRole("button", { name: /Switch to dark mode/i });
    await themeBtn.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: /Switch to light mode/i }).click();

    if (testInfo.project.name === "mobile") {
      await page.getByRole("button", { name: "Toggle menu" }).click();
      await expect(page.getByRole("navigation", { name: "Mobile navigation" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("navigation", { name: "Mobile navigation" })).toBeHidden();
    }
  });

  test("Search filters, cascading dropdowns, shortlist compare, refresh, and RequirementModal validation @route:/search", async ({
    page,
  }) => {
    const searchApi = page.waitForResponse((r) => r.url().includes("/api/v1/search/tutors"));
    await page.goto("/search");
    const res = await searchApi;
    expect(res.status()).toBe(200);
    const payload = await res.text();
    expect(payload).not.toContain('"latitude"');
    expect(payload).not.toContain('"longitude"');

    await assertNoHorizontalOverflow(page);

    // Filter controls render cleanly (City -> Area cascades; Board/Level/Subject allow direct lookup)
    const moreFiltersBtn = page.getByRole("button", { name: /^More filters$/i });
    if (await moreFiltersBtn.isVisible()) {
      await moreFiltersBtn.click();
    }
    await expect(page.getByRole("combobox", { name: "Category" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Board / Exam" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "City" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Area or Locality" })).toBeDisabled();
    await expect(page.getByRole("combobox", { name: "Sort tutors" })).toBeVisible();

    // Keyword boundary (WAF-safe non-matching query yields empty state, no script execution)
    await page.getByLabel("Search tutors by keyword").fill("nonexistent_qa_filter_check");
    await expect(page.getByText(/No tutors matched those filters/i)).toBeVisible();
    await page.getByRole("button", { name: "Reset Filters" }).click();
    await expect(page.getByLabel("Search tutors by keyword")).toHaveValue("");

    // Shortlist compare flow when live tutors exist
    const bookmarkBtns = page.locator('button[aria-label^="Shortlist "]');
    if ((await bookmarkBtns.count()) > 0) {
      await bookmarkBtns.first().click();
      const compareBtn = page.getByRole("button", { name: /Compare \(1\/3\)/i });
      await expect(compareBtn).toBeVisible();
      await page.reload();
      await expect(page.getByRole("button", { name: /Compare \(1\/3\)/i })).toBeVisible();
      await page.getByRole("button", { name: /Compare \(1\/3\)/i }).click();
      await expect(page.getByRole("dialog", { name: /Compare Shortlisted Tutors/i })).toBeVisible();
      await page.getByRole("button", { name: "Close comparison" }).click();
      // Clear shortlist cleanly
      await page.locator('button[aria-label^="Remove "]').first().click();
    }

    // Open RequirementModal and verify CLIENT-SIDE validation ONLY (never calls OTP endpoint!)
    const [metaRes, capsRes] = await Promise.all([
      page.request.get("/api/v1/search/data"),
      page.request.get("/api/v1/capabilities"),
    ]);
    const metaJson = (await metaRes.json()) as { areas?: unknown[]; categories?: unknown[] };
    const capsJson = capsRes.ok()
      ? ((await capsRes.json()) as {
          auth_mode?: string;
          email_auth_enabled?: boolean;
          sms_auth_enabled?: boolean;
          require_guardian_for_minors?: boolean;
          features?: Record<string, boolean>;
        })
      : null;
    const hasSeededAreas = Array.isArray(metaJson.areas) && metaJson.areas.length > 0;
    const hasSeededSubjects = Array.isArray(metaJson.categories) && metaJson.categories.length > 0;
    const reqDisabled =
      capsJson?.auth_mode === "DISABLED" || capsJson?.features?.lead_generation === false;

    await page.getByRole("button", { name: "Post Your Requirement" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Post Tuition Requirement/i });
    await expect(dialog).toBeVisible();

    let otpCalled = false;
    page.on("request", (req) => {
      if (req.url().includes("/api/v1/auth/otp/request")) otpCalled = true;
    });

    const submitBtn = dialog.getByRole("button", { name: /Send (OTP|Code) & Continue/i });
    if (reqDisabled) {
      await expect(submitBtn).toBeDisabled();
    } else {
      await submitBtn.click();
      if (hasSeededAreas && hasSeededSubjects) {
        await expect(
          dialog.getByText(/Enter your name and a valid (email address|10-digit Indian mobile)/i)
        ).toBeVisible();
      } else {
        await expect(dialog.getByText(/Select an active locality|Select a subject and level/i)).toBeVisible();
        test.info().annotations.push({
          type: "blocked",
          description: "Database has 0 seeded areas/subjects — RequirementModal contact validation branch not reachable.",
        });
      }
    }
    expect(otpCalled).toBe(false);

    // Minor age boundary reveals Guardian Consent section (when required by config)
    if (capsJson?.require_guardian_for_minors !== false) {
      const ageInput = dialog.locator('input[type="number"]').first();
      await ageInput.fill("15");
      await expect(dialog.getByText(/Parent \/ Guardian Consent Required/i)).toBeVisible();
    }
    await dialog.getByRole("button", { name: "Close modal" }).click();
    await expect(dialog).toBeHidden();
  });

  test.describe("Tutor profile invalid ID (expects 404 on API lookup)", () => {
    test.use({ expectHttpErrors: true });
    test("Tutor public profile route: invalid ID 404 UI & valid profile PII check @route:/tutors/[id]", async ({
      page,
    }) => {
      await page.goto("/tutors/qa-nonexistent-tutor-id-check");
      await expect(page.getByText(/Tutor Profile Not Found/i)).toBeVisible();
      await assertNoHorizontalOverflow(page);

      const searchRes = await page.request.get("/api/v1/search/tutors");
      if (searchRes.status() === 503) {
        test.info().annotations.push({
          type: "blocked",
          description: "Target server has no MySQL configured (search returned 503); valid profile check skipped.",
        });
        return;
      }
      expect(searchRes.status()).toBe(200);
      const data = (await searchRes.json()) as { tutors?: Array<{ id: string }> };
      if (Array.isArray(data.tutors) && data.tutors.length > 0) {
        const id = data.tutors[0].id;
        const profRes = await page.request.get(`/api/v1/search/tutors/${encodeURIComponent(id)}`);
        expect(profRes.status()).toBe(200);
        const rawJson = await profRes.text();
        expect(rawJson).not.toContain('"latitude"');
        expect(rawJson).not.toContain('"longitude"');
        expect(rawJson).not.toContain('"mobile"');
        expect(rawJson).not.toContain('"email"');
        expect(rawJson).not.toContain('"password_hash"');
        expect(rawJson).not.toContain('"pincode"');

        await page.goto(`/tutors/${id}`);
        await expect(page.getByText(/Match Score/i)).toBeVisible();
        await expect(page.getByText(/phone number and email are kept private until you send a tuition request/i)).toBeVisible();
        await assertNoHorizontalOverflow(page);
      }
    });
  });

  test("Auth page adapts to capabilities, validates client-side & shows minor consent (zero OTP calls) @route:/auth", async ({
    page,
  }) => {
    let otpSent = false;
    page.on("request", (req) => {
      if (req.url().includes("/api/v1/auth/otp/request")) otpSent = true;
    });

    const capsPromise = page.waitForResponse((r) => r.url().includes("/api/v1/capabilities"));
    await page.goto("/auth");
    const capsRes = await capsPromise;
    const caps = capsRes.ok()
      ? ((await capsRes.json()) as {
          auth_mode?: string;
          email_auth_enabled?: boolean;
          sms_auth_enabled?: boolean;
          require_guardian_for_minors?: boolean;
        })
      : { auth_mode: "SMS_ONLY", email_auth_enabled: false, sms_auth_enabled: true };

    await expect(page.locator("body")).not.toContainText("123456");
    await assertNoHorizontalOverflow(page);

    if (caps.auth_mode === "DISABLED") {
      await expect(page.getByText(/Verification Unavailable/i)).toBeVisible();
      await expect(page.getByRole("button", { name: /Send \d+-Digit Code/i })).toBeDisabled();
    } else if (caps.email_auth_enabled) {
      await expect(page.getByRole("heading", { name: /Verify Email Address/i })).toBeVisible();
      await page.getByRole("radio", { name: /Student \/ Parent/i }).click();
      await page.getByPlaceholder("you@example.com").fill("not-an-email");
      await page.getByRole("button", { name: /Send \d+-Digit Code/i }).click();
      await expect(page.getByText(/Enter a valid email address/i)).toBeVisible();

      await page.getByPlaceholder("you@example.com").fill("qa@example.com");
      await page.getByRole("button", { name: /Send \d+-Digit Code/i }).click();
      await expect(page.getByText(/Explicit DPDP Act 2023 consent is required/i)).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { name: /Verify Mobile Number/i })).toBeVisible();
      await page.getByRole("radio", { name: /Student \/ Parent/i }).click();
      await page.getByPlaceholder("9XXXXXXXXX").fill("12345");
      await page.getByRole("button", { name: /Send \d+-Digit Code/i }).click();
      await expect(page.getByText(/Enter a valid 10-digit Indian mobile number/i)).toBeVisible();

      await page.getByPlaceholder("9XXXXXXXXX").fill("9876543210");
      await page.getByRole("button", { name: /Send \d+-Digit Code/i }).click();
      await expect(page.getByText(/Explicit DPDP Act 2023 consent is required/i)).toBeVisible();
    }

    // Minor age boundary (<18) shows guardian requirement notice on LEAD_SUBMIT only
    if (caps.require_guardian_for_minors !== false && caps.auth_mode !== "DISABLED") {
      await page.locator('input[type="number"]').fill("16");
      await expect(page.getByText(/Minor detected/i)).toBeVisible();
      await page.getByRole("radio", { name: /Sign in to existing account/i }).click();
      await expect(page.getByText(/Minor detected/i)).toBeHidden();
      await expect(page.locator("#auth-full-name")).toBeHidden();
      await expect(page.locator("#auth-age")).toBeHidden();
      await expect(page.locator('input[type="checkbox"]')).toBeHidden();
      await expect(page.getByText(/By signing in, you agree to our/i)).toBeVisible();
    }

    expect(otpSent).toBe(false);
  });

  const legalRoutes = [
    { path: "/privacy", tag: "@route:/privacy" },
    { path: "/terms", tag: "@route:/terms" },
    { path: "/disclaimer", tag: "@route:/disclaimer" },
    { path: "/acceptable-use", tag: "@route:/acceptable-use" },
    { path: "/intellectual-property", tag: "@route:/intellectual-property" },
  ];

  for (const lr of legalRoutes) {
    test(`Legal page renders with unique title, canonical, and clean layout ${lr.tag}`, async ({
      page,
    }) => {
      const res = await page.goto(lr.path);
      expect(res?.status()).toBe(200);
      const title = await page.title();
      expect(title).not.toContain("GuruKhojo | GuruKhojo");
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical).toContain(lr.path);
      await expect(page.locator("h1").first()).toBeVisible();
      await assertNoHorizontalOverflow(page);
    });
  }

  test("Contact page has real operator details without placeholder tokens @route:/contact", async ({
    page,
  }) => {
    const res = await page.goto("/contact");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: /Contact & Grievance/i })).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toContain("[OPERATOR_TO_FILL");
    expect(text).not.toContain("[OPERATOR_FULL_NAME]");
    await assertNoHorizontalOverflow(page);
  });

  test.describe("Data Rights (expects 401 on anonymous consent check)", () => {
    test.use({ expectHttpErrors: true });
    test("Data Rights page hides consent history when unauthenticated @route:/data-rights", async ({
      page,
    }) => {
      const res = await page.goto("/data-rights");
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { name: /Data & Privacy Rights/i })).toBeVisible();
      await expect(page.getByRole("link", { name: /Sign In to Request Copy/i })).toBeVisible();
      await expect(page.getByRole("link", { name: /Sign In to Request Deletion/i })).toBeVisible();
      const text = await page.locator("body").innerText();
      expect(text).not.toContain("LEAD_SUBMIT_PROCESSING");
      expect(text).not.toContain("consent_logs");
      await assertNoHorizontalOverflow(page);
    });
  });
});
