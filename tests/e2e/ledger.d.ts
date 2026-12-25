declare module "./ledger.mjs" {
  export interface LedgerEntry {
    id: string;
    runId: string;
    targetUrl: string;
    role: string;
    description: string;
    restoreMethod: string;
    restorePath: string;
    restoreBody?: unknown;
    status?: "OPEN" | "RESTORED" | "REMOVED" | "FAILED";
    note?: string;
    createdAt?: string;
    updatedAt?: string;
  }
  export const RESULTS_DIR: string;
  export const LEDGER_PATH: string;
  export function ensureResultsDir(): void;
  export function readLedger(): { runId: string; baseUrl: string; entries: LedgerEntry[] };
  export function writeLedger(ledger: { runId: string; baseUrl: string; entries: LedgerEntry[] }): void;
  export function recordLedgerEntry(entry: LedgerEntry): void;
  export function markLedgerEntry(id: string, status: "OPEN" | "RESTORED" | "REMOVED" | "FAILED", note?: string): void;
}
