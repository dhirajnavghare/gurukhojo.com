import { test, expect, assertNoHorizontalOverflow } from "./fixtures";
import { getRoleJwt } from "./env";

function requireRole(role: "STUDENT" | "TUTOR" | "AGENCY_ADMIN" | "STAFF" | "MAIN_ADMIN") {
  if (!getRoleJwt(role)) {
    test.info().annotations.push({
      type: "blocked",
      description: `Missing QA_${role}_JWT secret in environment.`,
    });
    test.skip();
    return false;
  }
  return true;
}

test.describe("Authenticated READ-Only Portal Verification", () => {
  test("STUDENT portal & signed-in consent history @route:/student", async ({ page, loginAs }) => {
    if (!requireRole("STUDENT")) return;
    await loginAs("STUDENT");

    await page.goto("/student");
    await expect(page.getByRole("heading", { name: /My Tuition Requirements/i })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("MOCK_");
    await assertNoHorizontalOverflow(page);

    await page.goto("/data-rights");
    await expect(page.getByRole("heading", { name: /Data & Privacy Rights/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Submit Access Request/i })).toBeVisible();
  });

  test("TUTOR dashboard & wizard load cleanly @route:/tutor @route:/tutor/wizard", async ({
    page,
    loginAs,
  }) => {
    if (!requireRole("TUTOR")) return;
    await loginAs("TUTOR");

    await page.goto("/tutor");
    await expect(page.getByRole("heading", { name: /Tutor Dashboard/i })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("+91 98230 44551");
    await assertNoHorizontalOverflow(page);

    await page.goto("/tutor/wizard");
    await expect(page.getByRole("heading", { name: /4-Step Tutor Profile Wizard/i })).toBeVisible();
    await page.getByRole("button", { name: /Step 2/i }).click();
    await expect(page.getByText(/Academic Profile/i)).toBeVisible();
    await page.getByRole("button", { name: /Step 3/i }).click();
    await expect(page.getByText(/Logistics & Service Areas/i)).toBeVisible();
    await page.getByRole("button", { name: /Step 4/i }).click();
    await expect(page.getByText(/Verification Documents/i)).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("AGENCY console, staff list & onboarding GSTIN validation @route:/agency @route:/agency/staff @route:/agency/onboarding", async ({
    page,
    loginAs,
  }) => {
    if (!requireRole("AGENCY_ADMIN")) return;
    await loginAs("AGENCY_ADMIN");

    await page.goto("/agency");
    await expect(page.getByRole("heading", { name: /Agency Console/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto("/agency/staff");
    await expect(page.getByRole("heading", { name: /Agency Staff/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto("/agency/onboarding");
    await expect(page.getByRole("heading", { name: /Agency Onboarding Setup/i })).toBeVisible();
    // Client-side GSTIN boundary validation only (no submit)
    await page.getByPlaceholder("27AABCU9603R1ZM").fill("INVALID");
    await expect(page.getByText(/Invalid GSTIN format/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Complete Agency Setup/i })).toBeDisabled();
    await assertNoHorizontalOverflow(page);
  });

  test("STAFF manual redaction queue @route:/staff", async ({ page, loginAs }) => {
    if (!requireRole("STAFF")) return;
    await loginAs("STAFF");

    await page.goto("/staff");
    await expect(page.getByRole("heading", { name: /Staff Redaction Queue/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("MAIN_ADMIN KPI dashboard @route:/admin", async ({ page, loginAs }) => {
    if (!requireRole("MAIN_ADMIN")) return;
    await loginAs("MAIN_ADMIN");

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: /Admin KPI Dashboard/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("MAIN_ADMIN verification queue @route:/admin/verification", async ({ page, loginAs }) => {
    if (!requireRole("MAIN_ADMIN")) return;
    await loginAs("MAIN_ADMIN");

    await page.goto("/admin/verification");
    await expect(page.getByRole("heading", { name: /Tutor Verification Queue/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("MAIN_ADMIN lead pipeline filters @route:/admin/leads", async ({ page, loginAs }) => {
    if (!requireRole("MAIN_ADMIN")) return;
    await loginAs("MAIN_ADMIN");

    await page.goto("/admin/leads");
    await expect(page.getByRole("heading", { name: /Lead Pipeline/i })).toBeVisible();
    await page.getByRole("button", { name: /^Enrolled$/i }).click();
    await expect(page.getByRole("button", { name: /^Enrolled$/i })).toHaveClass(/gk-tab-active/);
    await page.getByRole("button", { name: /^All Leads$/i }).click();
    await expect(page.getByRole("button", { name: /^All Leads$/i })).toHaveClass(/gk-tab-active/);
    await assertNoHorizontalOverflow(page);
  });

  test("MAIN_ADMIN governance tabs @route:/admin/governance", async ({ page, loginAs }) => {
    if (!requireRole("MAIN_ADMIN")) return;
    await loginAs("MAIN_ADMIN");

    await page.goto("/admin/governance");
    await expect(page.getByRole("heading", { name: /Subjects, Locations & Caps/i })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Redis");
    for (const label of [/^Cities/, /^Density Caps/, /^Update Requests/, /^Subject Requests/]) {
      const btn = page.getByRole("button", { name: label });
      await btn.click();
      await expect(btn).toHaveClass(/gk-tab-active/);
    }
    await assertNoHorizontalOverflow(page);
  });

  test("MAIN_ADMIN trust & safety tabs @route:/admin/trust-safety", async ({ page, loginAs }) => {
    if (!requireRole("MAIN_ADMIN")) return;
    await loginAs("MAIN_ADMIN");

    await page.goto("/admin/trust-safety");
    await expect(page.getByRole("heading", { name: /Trust, Safety/i })).toBeVisible();
    for (const label of [/^Blacklist/, /^Agencies/, /^Staff/, /^Audit Log/]) {
      await page.getByRole("button", { name: label }).click();
    }
    await assertNoHorizontalOverflow(page);
  });

  test("MAIN_ADMIN feedback queue @route:/admin/feedback", async ({ page, loginAs }) => {
    if (!requireRole("MAIN_ADMIN")) return;
    await loginAs("MAIN_ADMIN");

    await page.goto("/admin/feedback");
    await expect(page.getByRole("heading", { name: /Feedback Management/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("MAIN_ADMIN settings view (read-only, never saves) @route:/admin/settings", async ({
    page,
    loginAs,
  }) => {
    if (!requireRole("MAIN_ADMIN")) return;
    await loginAs("MAIN_ADMIN");

    await page.goto("/admin/settings");
    await expect(
      page.getByRole("heading", { name: /Platform Settings/i })
    ).toBeVisible();
    await page.getByRole("button", { name: /^Business Rules/i }).click();
    await expect(page.getByText("match_radius_km")).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });
});
