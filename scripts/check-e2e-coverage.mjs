#!/usr/bin/env node
/**
 * Coverage-gap detector: ensures EVERY Next.js route under src/app/**\/page.tsx
 * is registered in tests/e2e/route-inventory.json AND referenced with `@route:<path>`
 * inside an existing Playwright spec file.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const APP_DIR = path.join(ROOT, "src/app");
const INVENTORY_PATH = path.join(ROOT, "tests/e2e/route-inventory.json");

function walkPages(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkPages(full));
    else if (entry.name === "page.tsx") out.push(full);
  }
  return out;
}

function toRoute(filePath) {
  const rel = path.relative(APP_DIR, path.dirname(filePath)).replace(/\\/g, "/");
  return rel === "" ? "/" : `/${rel}`;
}

const discovered = walkPages(APP_DIR).map(toRoute).sort();
const inventory = JSON.parse(fs.readFileSync(INVENTORY_PATH, "utf8"));
const map = new Map(inventory.routes.map((r) => [r.route, r]));

const gaps = [];
const stale = [];

for (const route of discovered) {
  const entry = map.get(route);
  if (!entry) {
    gaps.push(`${route} (missing from tests/e2e/route-inventory.json)`);
    continue;
  }
  const specPath = path.join(ROOT, entry.specFile);
  if (!fs.existsSync(specPath)) {
    gaps.push(`${route} (spec file missing: ${entry.specFile})`);
    continue;
  }
  const content = fs.readFileSync(specPath, "utf8");
  const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match exact @route:<path> token so /search never satisfies / or /tutor/wizard never satisfies /tutor.
  const tagRe = new RegExp(`@route:${escaped}(?![a-zA-Z0-9_/\\-[\\]])`);
  if (!tagRe.test(content)) {
    gaps.push(`${route} (missing exact "@route:${route}" marker in ${entry.specFile})`);
  }
}

for (const route of map.keys()) {
  if (!discovered.includes(route)) stale.push(route);
}

console.log(`Playwright Route Coverage: ${discovered.length - gaps.length}/${discovered.length} routes covered`);
if (stale.length > 0) {
  console.warn(`Stale inventory entries (route removed): ${stale.join(", ")}`);
}
if (gaps.length > 0) {
  console.error("COVERAGE GAPS DETECTED:");
  for (const g of gaps) console.error(`  - ${g}`);
  process.exit(1);
}
console.log("All discovered routes are mapped to Playwright specs.");
