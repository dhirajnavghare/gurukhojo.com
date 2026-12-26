import { test as base, expect, type Page, type TestInfo } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { getCookieOptionsForBase, getRoleJwt, QA_BASE_URL, scrubPii, type QaRole } from "./env";

export { expect };

interface QaFixtures {
  expectHttpErrors: boolean;
  runtimeErrors: string[];
  safeScreenshot: (label?: string) => Promise<void>;
  loginAs: (role: QaRole) => Promise<boolean>;
}

/** Mask potentially sensitive DOM nodes before any screenshot is saved. */
export async function takeMaskedScreenshot(page: Page, testInfo: TestInfo, label = "failure") {
  const dir = path.join(process.cwd(), "qa-results", "screenshots");
  fs.mkdirSync(dir, { recursive: true });
  const safeName = `${testInfo.project.name}-${label}-${Date.now()}`.replace(/[^a-zA-Z0-9._-]/g, "_");
  const filePath = path.join(dir, `${safeName}.png`);
  const masks = [
    page.locator('input[type="tel"]'),
    page.locator('input[type="email"]'),
    page.locator('input[type="password"]'),
    page.locator('input[placeholder*="9X"]'),
    page.locator('input[placeholder*="mobile" i]'),
    page.locator('input[placeholder*="email" i]'),
    page.locator('a[href^="mailto:"]'),
    page.locator('a[href^="tel:"]'),
    page.locator("[data-pii]"),
    page.locator(".font-mono"),
  ];
  try {
    await page.screenshot({ path: filePath, fullPage: true, mask: masks });
    await testInfo.attach(safeName, { path: filePath, contentType: "image/png" });
  } catch {
    // Non-fatal if page closed
  }
}

/** Verify no horizontal scrollbar overflow on current viewport. */
export async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

export const test = base.extend<QaFixtures>({
  expectHttpErrors: [false, { option: true }],

  runtimeErrors: [
    async ({ page, expectHttpErrors }, use, testInfo) => {
      const errors: string[] = [];

      const onPageError = (err: Error) => {
        errors.push(`PAGEERROR: ${scrubPii(err.message)}`);
      };
      const onConsole = (msg: { type: () => string; text: () => string }) => {
        if (msg.type() === "error") {
          const text = msg.text();
          // Ignore intentional negative-test network logs when expectHttpErrors is true
          if (expectHttpErrors && /status of (400|401|403|404|429)/.test(text)) return;
          errors.push(`CONSOLE_ERROR: ${scrubPii(text)}`);
        }
      };
      const onResponse = (res: { status: () => number; url: () => string }) => {
        if (res.status() >= 500) {
          errors.push(`HTTP_${res.status()}: ${scrubPii(res.url())}`);
        }
      };

      page.on("pageerror", onPageError);
      page.on("console", onConsole);
      page.on("response", onResponse);

      await use(errors);

      page.off("pageerror", onPageError);
      page.off("console", onConsole);
      page.off("response", onResponse);

      if (testInfo.status !== testInfo.expectedStatus) {
        await takeMaskedScreenshot(page, testInfo, "failed");
      }
      if (errors.length > 0 && testInfo.status === "passed") {
        await takeMaskedScreenshot(page, testInfo, "runtime-errors");
        throw new Error(`Unexpected runtime errors:\n${errors.join("\n")}`);
      }
    },
    { auto: true },
  ],

  safeScreenshot: async ({ page }, use, testInfo) => {
    await use(async (label = "check") => {
      await takeMaskedScreenshot(page, testInfo, label);
    });
  },

  loginAs: async ({ context }, use) => {
    await use(async (role: QaRole) => {
      const token = getRoleJwt(role);
      if (!token) return false;
      await context.addCookies([getCookieOptionsForBase(token, QA_BASE_URL)]);
      return true;
    });
  },
});
