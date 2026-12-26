import { defineConfig, devices } from "@playwright/test";

const BASE_URL = (process.env.QA_BASE_URL || "https://qa.gurukhojo.com").replace(/\/$/, "");
const IS_CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  outputDir: "qa-results/test-output",
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  // Sequential single-worker execution protects shared QA accounts and live rate limits
  fullyParallel: false,
  workers: 1,
  forbidOnly: IS_CI,
  // 1 retry so transient blips surface honestly as FLAKY (-> INCOMPLETE verdict)
  retries: 1,
  reporter: [
    ["list"],
    ["html", { outputFolder: "qa-results/html-report", open: "never" }],
    ["./tests/e2e/reporter.ts"],
  ],
  use: {
    baseURL: BASE_URL,
    // Keep screenshots/traces off in CI so unmasked session cookies and PII are never uploaded.
    screenshot: "off",
    video: "off",
    trace: IS_CI ? "off" : "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 25_000,
    ignoreHTTPSErrors: false,
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
      },
      // Execute reversible write specs only once (desktop) to avoid duplicate state mutations
      testIgnore: /staging-writes\.spec\.ts/,
    },
  ],
});
