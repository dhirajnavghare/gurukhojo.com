import fs from "node:fs";
import path from "node:path";

export const RESULTS_DIR = path.join(process.cwd(), "qa-results");
export const LEDGER_PATH = path.join(RESULTS_DIR, "ledger.json");

export function ensureResultsDir() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
}

export function readLedger() {
  try {
    if (!fs.existsSync(LEDGER_PATH)) {
      return { runId: process.env.QA_RUN_ID || "", baseUrl: process.env.QA_BASE_URL || "", entries: [] };
    }
    return JSON.parse(fs.readFileSync(LEDGER_PATH, "utf8"));
  } catch {
    return { runId: process.env.QA_RUN_ID || "", baseUrl: process.env.QA_BASE_URL || "", entries: [] };
  }
}

export function writeLedger(ledger) {
  ensureResultsDir();
  fs.writeFileSync(LEDGER_PATH, JSON.stringify(ledger, null, 2));
}

export function recordLedgerEntry(entry) {
  const ledger = readLedger();
  if (!ledger.runId && entry.runId) ledger.runId = entry.runId;
  if (!ledger.baseUrl && entry.targetUrl) ledger.baseUrl = entry.targetUrl;
  ledger.entries.push({
    ...entry,
    createdAt: new Date().toISOString(),
    status: entry.status || "OPEN",
  });
  writeLedger(ledger);
}

export function markLedgerEntry(id, status, note) {
  const ledger = readLedger();
  const target = ledger.entries.find((e) => e.id === id);
  if (target) {
    target.status = status;
    target.updatedAt = new Date().toISOString();
    if (note) target.note = note;
  }
  writeLedger(ledger);
}
