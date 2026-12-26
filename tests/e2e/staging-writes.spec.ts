import { test, expect, assertNoHorizontalOverflow } from "./fixtures";
import { getRoleJwt, isProductionUrl, isStagingWriteEnabled, QA_BASE_URL, QA_RUN_ID } from "./env";
import { markLedgerEntry, recordLedgerEntry } from "./ledger.mjs";

/**
 * Approved REVERSIBLE WRITE tests — STRICTLY STAGING-ONLY (qa.gurukhojo.com).
 * Hard-blocked on live production (gurukhojo.com) even if env flags are misconfigured.
 * Every mutation records a restore entry in qa-results/ledger.json before sending the write.
 */
function guardStagingWrite(role: "TUTOR" | "AGENCY_ADMIN") {
  if (isProductionUrl(QA_BASE_URL)) {
    test.info().annotations.push({
      type: "blocked",
      description: "Production safety rule: write tests are permanently blocked on gurukhojo.com.",
    });
    test.skip();
    return false;
  }
  if (!isStagingWriteEnabled()) {
    test.info().annotations.push({
      type: "blocked",
      description: "Set QA_ALLOW_STAGING_WRITES=true on qa.gurukhojo.com to run reversible write tests.",
    });
    test.skip();
    return false;
  }
  if (!getRoleJwt(role)) {
    test.info().annotations.push({
      type: "blocked",
      description: `Missing QA_${role}_JWT secret for staging write test.`,
    });
    test.skip();
    return false;
  }
  return true;
}

test.describe("STAGING ONLY — Approved Reversible Writes with Guaranteed Restore", () => {
  test("TUTOR bio edit persists across reload and restores cleanly @route:/tutor/profile", async ({
    page,
    loginAs,
  }) => {
    if (!guardStagingWrite("TUTOR")) return;
    await loginAs("TUTOR");

    const initRes = await page.request.get("/api/v1/tutor/profile");
    expect(initRes.status()).toBe(200);
    const initial = (await initRes.json()) as { bio?: string | null };
    const originalBio = typeof initial.bio === "string" ? initial.bio : "";
    const markerBio = `${originalBio ? `${originalBio}\n` : ""}[${QA_RUN_ID}_BIO_CHECK]`;
    const ledgerId = `${QA_RUN_ID}_tutor_bio`;

    recordLedgerEntry({
      id: ledgerId,
      runId: QA_RUN_ID,
      targetUrl: QA_BASE_URL,
      role: "TUTOR",
      description: "Restore QA tutor bio",
      restoreMethod: "PUT",
      restorePath: "/api/v1/tutor/profile",
      restoreBody: { bio: originalBio },
    });

    try {
      await page.goto("/tutor/profile");
      await assertNoHorizontalOverflow(page);

      const bioBox = page.locator("textarea").first();
      await bioBox.fill(markerBio);

      // Save + double-click resilience (rapid second click while saving shouldn't fail or corrupt)
      const saveBtn = page.getByRole("button", { name: /Save Changes/i });
      const putPromise = page.waitForResponse(
        (r) => r.url().includes("/api/v1/tutor/profile") && r.request().method() === "PUT"
      );
      await Promise.all([saveBtn.click(), saveBtn.click({ force: true }).catch(() => {})]);
      const putRes = await putPromise;
      expect(putRes.status()).toBe(200);

      // Verify persistence after full reload
      await page.reload();
      await expect(page.locator("textarea").first()).toHaveValue(markerBio);
    } finally {
      const restore = await page.request.put("/api/v1/tutor/profile", {
        data: { bio: originalBio },
        headers: { Origin: QA_BASE_URL },
      });
      if (restore.ok()) {
        markLedgerEntry(ledgerId, "RESTORED", "Original bio restored inline.");
      } else {
        markLedgerEntry(ledgerId, "FAILED", `Inline restore failed HTTP ${restore.status()}`);
        throw new Error(`Failed to restore QA tutor bio: HTTP ${restore.status()}`);
      }
    }
  });

  test("TUTOR busy schedule validation, add, reload persistence, and cleanup @route:/tutor/schedule", async ({
    page,
    loginAs,
  }) => {
    if (!guardStagingWrite("TUTOR")) return;
    await loginAs("TUTOR");

    const initRes = await page.request.get("/api/v1/tutor/busy-slots");
    expect(initRes.status()).toBe(200);
    const initial = (await initRes.json()) as {
      slots?: Array<{ id?: string; day_of_week: number | null; slot_start: string; slot_end: string }>;
    };
    const originalSlots = Array.isArray(initial.slots) ? initial.slots : [];
    const ledgerId = `${QA_RUN_ID}_tutor_slots`;

    recordLedgerEntry({
      id: ledgerId,
      runId: QA_RUN_ID,
      targetUrl: QA_BASE_URL,
      role: "TUTOR",
      description: "Restore QA tutor busy slots",
      restoreMethod: "PUT",
      restorePath: "/api/v1/tutor/busy-slots",
      restoreBody: { slots: originalSlots },
    });

    try {
      await page.goto("/tutor/schedule");
      await assertNoHorizontalOverflow(page);

      // Boundary check: start >= end rejected client-side
      const timeInputs = page.locator('input[type="time"]');
      await timeInputs.nth(0).fill("18:00");
      await timeInputs.nth(1).fill("16:00");
      await page.getByRole("button", { name: /Add Busy Slot/i }).click();
      await expect(page.getByText(/Start time must be earlier than end time/i)).toBeVisible();

      // Add a unique off-hours slot (06:15 - 06:45 Sunday)
      await page.locator("select").first().selectOption("0");
      await timeInputs.nth(0).fill("06:15");
      await timeInputs.nth(1).fill("06:45");
      const addResp = page.waitForResponse(
        (r) => r.url().includes("/api/v1/tutor/busy-slots") && r.request().method() === "PUT"
      );
      await page.getByRole("button", { name: /Add Busy Slot/i }).click();
      expect((await addResp).status()).toBe(200);

      // Verify persistence on reload
      await page.reload();
      await expect(page.getByText(/06:15 – 06:45/)).toBeVisible();

      // Delete the QA slot via UI & verify persistence on reload
      const delRow = page.getByTestId("busy-slot-row").filter({ hasText: "06:15 – 06:45" }).first();
      const delResp = page.waitForResponse(
        (r) => r.url().includes("/api/v1/tutor/busy-slots") && r.request().method() === "PUT"
      );
      await delRow.getByRole("button", { name: "Delete busy slot" }).click();
      expect((await delResp).status()).toBe(200);

      await page.reload();
      await expect(page.getByText(/06:15 – 06:45/)).toHaveCount(0);
    } finally {
      const restore = await page.request.put("/api/v1/tutor/busy-slots", {
        data: { slots: originalSlots },
        headers: { Origin: QA_BASE_URL },
      });
      if (restore.ok()) {
        markLedgerEntry(ledgerId, "RESTORED", "Original busy slots verified & restored.");
      } else {
        markLedgerEntry(ledgerId, "FAILED", `Restore failed HTTP ${restore.status()}`);
        throw new Error(`Failed to restore busy slots: HTTP ${restore.status()}`);
      }
    }
  });

  test("TUTOR availability toggle persists across reload and restores cleanly", async ({
    page,
    loginAs,
  }) => {
    if (!guardStagingWrite("TUTOR")) return;
    await loginAs("TUTOR");

    const initRes = await page.request.get("/api/v1/tutor/profile");
    expect(initRes.status()).toBe(200);
    const initial = (await initRes.json()) as { availability_status?: "AVAILABLE" | "BUSY" };
    const originalAvail = initial.availability_status === "BUSY" ? "BUSY" : "AVAILABLE";
    const expectedNext = originalAvail === "AVAILABLE" ? "BUSY" : "AVAILABLE";
    const ledgerId = `${QA_RUN_ID}_tutor_avail`;

    recordLedgerEntry({
      id: ledgerId,
      runId: QA_RUN_ID,
      targetUrl: QA_BASE_URL,
      role: "TUTOR",
      description: `Restore QA tutor availability to ${originalAvail}`,
      restoreMethod: "PATCH",
      restorePath: "/api/v1/tutor/availability",
      restoreBody: { availability: originalAvail },
    });

    try {
      await page.goto("/tutor");
      const patchPromise = page.waitForResponse(
        (r) => r.url().includes("/api/v1/tutor/availability") && r.request().method() === "PATCH"
      );
      await page.getByRole("button", { name: /Click to toggle/i }).click();
      expect((await patchPromise).status()).toBe(200);

      await page.reload();
      await expect(page.getByRole("button", { name: /Click to toggle/i })).toContainText(
        expectedNext === "BUSY" ? "Busy" : "Available"
      );
    } finally {
      const restore = await page.request.patch("/api/v1/tutor/availability", {
        data: { availability: originalAvail },
        headers: { Origin: QA_BASE_URL },
      });
      if (restore.ok()) {
        markLedgerEntry(ledgerId, "RESTORED", `Availability restored to ${originalAvail}.`);
      } else {
        markLedgerEntry(ledgerId, "FAILED", `Restore failed HTTP ${restore.status()}`);
        throw new Error(`Failed to restore availability: HTTP ${restore.status()}`);
      }
    }
  });

  test("AGENCY_ADMIN tutor direct_access toggle persists and restores cleanly", async ({
    page,
    loginAs,
  }) => {
    if (!guardStagingWrite("AGENCY_ADMIN")) return;
    await loginAs("AGENCY_ADMIN");

    const initRes = await page.request.get("/api/v1/agency/tutors");
    expect(initRes.status()).toBe(200);
    const data = (await initRes.json()) as {
      tutors?: Array<{ id: string; full_name?: string; direct_access: number | boolean; availability_status: string }>;
    };
    const qaTutor = data.tutors?.[0];
    if (!qaTutor) {
      test.info().annotations.push({
        type: "blocked",
        description: "No affiliated QA tutor present under QA agency account.",
      });
      test.skip();
      return;
    }

    const originalDirect = Boolean(qaTutor.direct_access);
    const ledgerId = `${QA_RUN_ID}_agency_tutor_direct`;

    recordLedgerEntry({
      id: ledgerId,
      runId: QA_RUN_ID,
      targetUrl: QA_BASE_URL,
      role: "AGENCY_ADMIN",
      description: `Restore QA agency tutor direct_access to ${originalDirect}`,
      restoreMethod: "PUT",
      restorePath: "/api/v1/agency/tutors",
      restoreBody: { tutor_id: qaTutor.id, direct_access: originalDirect },
    });

    try {
      await page.goto("/agency");
      const putPromise = page.waitForResponse(
        (r) => r.url().includes("/api/v1/agency/tutors") && r.request().method() === "PUT"
      );
      await page.getByRole("button", { name: "Toggle Direct" }).first().click();
      expect((await putPromise).status()).toBe(200);

      await page.reload();
      const verifyRes = await page.request.get("/api/v1/agency/tutors");
      expect(verifyRes.status()).toBe(200);
      const verifyData = (await verifyRes.json()) as {
        tutors?: Array<{ id: string; direct_access: number | boolean }>;
      };
      const persisted = verifyData.tutors?.find((t) => t.id === qaTutor.id);
      expect(Boolean(persisted?.direct_access)).toBe(!originalDirect);
    } finally {
      const restore = await page.request.put("/api/v1/agency/tutors", {
        data: { tutor_id: qaTutor.id, direct_access: originalDirect },
        headers: { Origin: QA_BASE_URL },
      });
      if (restore.ok()) {
        markLedgerEntry(ledgerId, "RESTORED", `Restored direct_access=${originalDirect}.`);
      } else {
        markLedgerEntry(ledgerId, "FAILED", `Restore failed HTTP ${restore.status()}`);
        throw new Error(`Failed to restore agency tutor direct_access: HTTP ${restore.status()}`);
      }
    }
  });
});
