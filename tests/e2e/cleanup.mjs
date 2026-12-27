#!/usr/bin/env node
/**
 * Always-run cleanup & restoration script for QA ledger entries.
 * Never prints secrets or PII. Exits non-zero if ANY record fails restoration or remains OPEN.
 */
import { LEDGER_PATH, readLedger, writeLedger } from "./ledger.mjs";
import fs from "node:fs";

function getRoleJwt(role) {
  const val = process.env[`QA_${role}_JWT`]?.trim();
  return val && val.split(".").length === 3 ? val : null;
}

function scrub(str) {
  return String(str || "")
    .replace(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]")
    .replace(/\b(\+?91[\s-]?)?[6-9]\d{9}\b/g, "[REDACTED_MOBILE]")
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, "[REDACTED_ID]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]");
}

async function main() {
  if (!fs.existsSync(LEDGER_PATH)) {
    console.log("[QA CLEANUP] No ledger entries created — nothing to restore.");
    return;
  }
  const ledger = readLedger();
  const openEntries = ledger.entries.filter((e) => e.status === "OPEN" || e.status === "FAILED");
  if (openEntries.length === 0) {
    console.log(`[QA CLEANUP] All ${ledger.entries.length} ledger entry(ies) already restored/removed.`);
    return;
  }

  let failures = 0;
  for (const entry of [...openEntries].reverse()) {
    const baseUrl = (entry.targetUrl || process.env.QA_BASE_URL || "").replace(/\/$/, "");
    const host = (() => {
      try {
        return new URL(baseUrl).hostname.toLowerCase();
      } catch {
        return "";
      }
    })();

    const expectedHost = (() => {
      try {
        return process.env.QA_BASE_URL ? new URL(process.env.QA_BASE_URL).hostname.toLowerCase() : "";
      } catch {
        return "";
      }
    })();

    if (
      process.env.QA_ENV === "production" ||
      !host ||
      host === "gurukhojo.com" ||
      host === "www.gurukhojo.com" ||
      (expectedHost && host !== expectedHost)
    ) {
      entry.status = "FAILED";
      entry.note = "Refusing automated cleanup write against production, mismatched, or invalid host.";
      failures += 1;
      continue;
    }

    const token = getRoleJwt(entry.role);
    if (!token) {
      entry.status = "FAILED";
      entry.note = `Missing QA_${entry.role}_JWT needed to restore entry.`;
      failures += 1;
      continue;
    }

    try {
      const res = await fetch(`${baseUrl}${entry.restorePath}`, {
        method: entry.restoreMethod || "PUT",
        headers: {
          "Content-Type": "application/json",
          Origin: baseUrl,
          Cookie: `gk_jwt=${token}`,
        },
        body: entry.restoreBody !== undefined ? JSON.stringify(entry.restoreBody) : undefined,
      });
      if (!res.ok) {
        entry.status = "FAILED";
        entry.note = `Restore returned HTTP ${res.status}`;
        failures += 1;
        console.error(`[QA CLEANUP FAIL] ${scrub(entry.description)} -> HTTP ${res.status}`);
      } else {
        entry.status = "RESTORED";
        entry.updatedAt = new Date().toISOString();
        entry.note = "Restored by cleanup script.";
        console.log(`[QA CLEANUP OK] ${scrub(entry.description)}`);
      }
    } catch (err) {
      entry.status = "FAILED";
      entry.note = scrub(err instanceof Error ? err.message : String(err));
      failures += 1;
      console.error(`[QA CLEANUP ERROR] ${scrub(entry.description)}: ${entry.note}`);
    }
  }

  writeLedger(ledger);

  const leftBehind = ledger.entries.filter((e) => e.status !== "RESTORED" && e.status !== "REMOVED");
  if (failures > 0 || leftBehind.length > 0) {
    console.error(`[QA CLEANUP] ${leftBehind.length} entry(ies) left behind.`);
    process.exitCode = 1;
  } else {
    console.log(`[QA CLEANUP] Verified 0 entries left behind (${ledger.entries.length} cleaned).`);
  }
}

main();
