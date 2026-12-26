import fs from "node:fs";
import path from "node:path";
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";

type ItemStatus = "PASS" | "FAIL" | "FLAKY" | "BLOCKED" | "NOT TESTED";

interface RecordedItem {
  title: string;
  project: string;
  status: ItemStatus;
  durationMs: number;
  note: string;
}

function scrub(input: string): string {
  return input
    .replace(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]")
    .replace(/\b(\+?91[\s-]?)?[6-9]\d{9}\b/g, "[REDACTED_MOBILE]")
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, "[REDACTED_ID]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]");
}

/**
 * Custom Playwright reporter producing qa-results/report.md & summary.json.
 * Enforces exact status taxonomy (PASS/FAIL/FLAKY/BLOCKED/NOT TESTED) and
 * verdict rules: VERIFIED | FAILED | INCOMPLETE.
 */
export default class QaMarkdownReporter implements Reporter {
  private items: Map<string, RecordedItem> = new Map();
  private baseUrl = "";

  onBegin(config: FullConfig, _suite: Suite) {
    this.baseUrl = config.projects[0]?.use?.baseURL || process.env.QA_BASE_URL || "";
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const project = test.parent.project()?.name || "default";
    const key = `${project}::${test.titlePath().slice(2).join(" > ")}`;
    const outcome = test.outcome();
    const blockedAnnotation = test.annotations.find((a) => a.type === "blocked" || a.type === "skip");

    let status: ItemStatus = "NOT TESTED";
    if (outcome === "expected") status = "PASS";
    else if (outcome === "flaky") status = "FLAKY";
    else if (outcome === "unexpected") status = "FAIL";
    else if (outcome === "skipped") status = blockedAnnotation ? "BLOCKED" : "NOT TESTED";

    const noteParts: string[] = [];
    if (blockedAnnotation?.description) noteParts.push(blockedAnnotation.description);
    if (result.error?.message) {
      noteParts.push(result.error.message.split("\n")[0].slice(0, 220));
    }

    this.items.set(key, {
      title: test.titlePath().slice(2).join(" > "),
      project,
      status,
      durationMs: result.duration,
      note: scrub(noteParts.join(" | ")),
    });
  }

  onEnd(_result: FullResult) {
    const outDir = path.join(process.cwd(), "qa-results");
    fs.mkdirSync(outDir, { recursive: true });

    const all = Array.from(this.items.values());
    const counts = { PASS: 0, FAIL: 0, FLAKY: 0, BLOCKED: 0, "NOT TESTED": 0 };
    for (const item of all) counts[item.status] += 1;

    // Include ledger summary
    let ledgerEntries: Array<{ id: string; description: string; status: string; note?: string }> = [];
    const ledgerPath = path.join(outDir, "ledger.json");
    if (fs.existsSync(ledgerPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
        ledgerEntries = Array.isArray(raw.entries) ? raw.entries : [];
      } catch {
        ledgerEntries = [];
      }
    }
    const leftBehind = ledgerEntries.filter((e) => e.status !== "RESTORED" && e.status !== "REMOVED");

    // Static risky items intentionally blocked by safety rules
    const riskyBlocked = [
      "OTP Send & Verify (`POST /api/v1/auth/otp/request` & `/verify`, minor guardian OTP, rate limits)",
      "Student Lead Submit (`POST /api/v1/leads`) & Complaint Filing (`POST /api/v1/complaints`)",
      "Data Rights Grievance / Access / Erasure Writes (`POST /api/v1/privacy/*`)",
      "Session Logout on shared QA cookie (`POST /api/v1/auth/logout` — would revoke CI secret session)",
      "Tutor Document Upload (`POST /api/v1/tutor/documents`), Submit for Verification, Accept/Reject Lead, Update Request",
      "Agency Staff Create (`POST /api/v1/agency/staff`) & Setup Complete (`POST /api/v1/agency/setup/complete`)",
      "Staff Document Lock/Redact/Reject (`POST /api/v1/staff/documents/[id]`)",
      "Admin Lead Reassign/Reopen, Tutor Verify/Suspend, Governance Mutations, Complaint Resolve, Blacklist, Feedback Resolve, Platform Settings Save, Cron Run",
    ];

    let verdict: "VERIFIED" | "FAILED" | "INCOMPLETE" = "VERIFIED";
    if (counts.FAIL > 0 || leftBehind.length > 0) {
      verdict = "FAILED";
    } else if (counts.FLAKY > 0 || counts.BLOCKED > 0 || counts["NOT TESTED"] > 0 || riskyBlocked.length > 0) {
      verdict = "INCOMPLETE";
    }

    const lines: string[] = [
      `# GuruKhojo Live Playwright QA Report`,
      ``,
      `- **Target URL:** \`${scrub(this.baseUrl)}\``,
      `- **Run ID:** \`${scrub(process.env.QA_RUN_ID || "local")}\``,
      `- **Timestamp:** ${new Date().toISOString()}`,
      `- **Verdict:** **${verdict}**`,
      `- **Counts:** PASS=${counts.PASS} · FAIL=${counts.FAIL} · FLAKY=${counts.FLAKY} · BLOCKED=${counts.BLOCKED} · NOT TESTED=${counts["NOT TESTED"]}`,
      ``,
      `## Automated Inventory Results`,
      ``,
      `| Viewport | Test | Status | Time | Notes |`,
      `|---|---|---|---|---|`,
      ...all.map(
        (i) =>
          `| ${i.project} | ${scrub(i.title).replace(/\|/g, "/")} | \`${i.status}\` | ${i.durationMs}ms | ${i.note.replace(/\|/g, "/")} |`
      ),
      ``,
      `## Records Created, Removed & Left Behind`,
      ``,
      `- **Total recorded mutations:** ${ledgerEntries.length}`,
      `- **Restored / removed:** ${ledgerEntries.length - leftBehind.length}`,
      `- **Left behind:** ${leftBehind.length}`,
    ];

    if (ledgerEntries.length > 0) {
      lines.push(``, `| ID | Description | Status | Note |`, `|---|---|---|---|`);
      for (const e of ledgerEntries) {
        lines.push(`| ${e.id} | ${scrub(e.description)} | \`${e.status}\` | ${scrub(e.note || "")} |`);
      }
    }

    lines.push(
      ``,
      `## Blocked / Excluded Risky Actions (Manual Verification Steps)`,
      ``,
      `The following approved exclusions are marked \`BLOCKED\` to comply with live production safety rules:`,
      ``,
      ...riskyBlocked.map((r) => `- \`BLOCKED\` ${r}`),
      ``,
      `### Manual Checklist for Unverified Items`,
      `1. Verify SMS/email OTP delivery (incl. minor guardian OTP) manually on an isolated test phone/email.`,
      `2. Verify full student lead submission → tutor accept/reject → contact reveal → complaint flow using dedicated staging test accounts.`,
      `3. Verify tutor 4-step document upload + staff redaction + admin approval on dedicated staging accounts.`,
      `4. Verify \`POST /api/v1/auth/logout\` revokes the cookie on a disposable browser session.`,
      `5. Verify admin governance, blacklist, feedback resolve, and settings save strictly in staging or CI \`mysql:8.0\`.`,
      ``
    );

    const prefix = process.env.QA_REPORT_PREFIX || "";
    const reportMd = lines.join("\n");
    fs.writeFileSync(path.join(outDir, `${prefix}report.md`), reportMd);
    fs.writeFileSync(
      path.join(outDir, `${prefix}summary.json`),
      JSON.stringify({ verdict, counts, ledgerCount: ledgerEntries.length, leftBehind: leftBehind.length, baseUrl: this.baseUrl }, null, 2)
    );
  }
}
