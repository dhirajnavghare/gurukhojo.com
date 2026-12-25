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
    await expect(page.getByText(/Register with Mobile OTP/i)).toBeVisible();
    await page.getByRole("button", { name: /For Students & Parents/i }).click();
    await expect(page.getByText(/Browse Anonymously/i)).toBeVisible();

    // Toggle FAQ accordion -> verify answer expands/collapses
    const faqBtn = page.getByRole("button", { name: /When is my mobile number shared/i });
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

    // Filter controls render cleanly
    await expect(page.getByLabel("Filter by category")).toBeVisible();
    await expect(page.getByLabel("Filter by board")).toBeDisabled();
    await expect(page.getByLabel("Filter by area")).toBeVisible();
    await expect(page.getByLabel("Sort tutors")).toBeVisible();

    // Keyword boundary (XSS-safe string yields empty state, no script execution)
    await page.getByLabel("Search tutors by keyword").fill("<script>alert(1)</script>nonexistent_qa");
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
    const metaRes = await page.request.get("/api/v1/search/data");
    const metaJson = (await metaRes.json()) as { areas?: unknown[]; categories?: unknown[] };
    const hasSeededAreas = Array.isArray(metaJson.areas) && metaJson.areas.length > 0;
    const hasSeededSubjects = Array.isArray(metaJson.categories) && metaJson.categories.length > 0;

    await page.getByRole("button", { name: "Post Your Requirement" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Post Your Tuition Requirement/i });
    await expect(dialog).toBeVisible();

    let otpCalled = false;
    page.on("request", (req) => {
      if (req.url().includes("/api/v1/auth/otp/request")) otpCalled = true;
    });

    await dialog.getByRole("button", { name: /Send OTP & Continue/i }).click();
    if (hasSeededAreas && hasSeededSubjects) {
      await expect(dialog.getByText(/Enter your name and a valid 10-digit Indian mobile/i)).toBeVisible();
    } else {
      await expect(dialog.getByText(/Select an active locality|Select a subject and level/i)).toBeVisible();
      test.info().annotations.push({
        type: "blocked",
        description: "Database has 0 seeded areas/subjects — RequirementModal name/mobile validation branch not reachable.",
      });
    }
    expect(otpCalled).toBe(false);

    // Minor age boundary reveals Guardian Consent section
    const ageInput = dialog.locator('input[type="number"]').first();
    await ageInput.fill("15");
    await expect(dialog.getByText(/Parent \/ Guardian Consent Required/i)).toBeVisible();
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

        await page.goto(`/tutors/${id}`);
        await expect(page.getByText(/Composite Score/i)).toBeVisible();
        await expect(page.getByText(/phone number and email are intentionally hidden/i)).toBeVisible();
        await assertNoHorizontalOverflow(page);
      }
    });
  });

  test("Auth page client-side validation & minor consent notice (zero OTP calls) @route:/auth", async ({
    page,
  }) => {
    let otpSent = false;
    page.on("request", (req) => {
      if (req.url().includes("/api/v1/auth/otp/request")) otpSent = true;
    });

    await page.goto("/auth");
    await expect(page.getByRole("heading", { name: /Verify Mobile Number/i })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("123456");
    await assertNoHorizontalOverflow(page);

    // Invalid mobile rejected client-side
    await page.getByPlaceholder("9XXXXXXXXX").fill("12345");
    await page.getByRole("button", { name: /Send 6-Digit OTP/i }).click();
    await expect(page.getByText(/Enter a valid 10-digit Indian mobile number/i)).toBeVisible();

    // Missing consent rejected client-side (valid format synthetic number, never sent)
    await page.getByPlaceholder("9XXXXXXXXX").fill("9876543210");
    await page.getByRole("button", { name: /Send 6-Digit OTP/i }).click();
    await expect(page.getByText(/Explicit DPDP Act 2023 consent is required/i)).toBeVisible();

    // Minor age boundary (<18) shows guardian requirement notice
    await page.locator('input[type="number"]').fill("16");
    await expect(page.getByText(/Minor detected/i)).toBeVisible();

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
