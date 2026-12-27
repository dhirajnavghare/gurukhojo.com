#!/usr/bin/env node
/**
 * Deterministic CycloneDX 1.5 Software Bill of Materials (SBOM) generator.
 * Reads package.json + package-lock.json directly (zero external dependencies).
 *
 * Usage:
 *   node scripts/generate-sbom.mjs          # Writes SBOM.json
 *   node scripts/generate-sbom.mjs --check  # Fails non-zero if SBOM.json drifts from lockfile
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CHECK_ONLY = process.argv.includes("--check");
const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));

function sriToCycloneDxHash(integrity) {
  if (typeof integrity !== "string") return [];
  const match = integrity.match(/^(sha512|sha384|sha256|sha1)-([A-Za-z0-9+/=]+)$/);
  if (!match) return [];
  const algMap = { sha512: "SHA-512", sha384: "SHA-384", sha256: "SHA-256", sha1: "SHA-1" };
  return [
    {
      alg: algMap[match[1]],
      content: Buffer.from(match[2], "base64").toString("hex"),
    },
  ];
}

function buildPurl(pkgName, version) {
  const encoded = pkgName.startsWith("@")
    ? (() => {
        const slashIndex = pkgName.indexOf("/");
        const scopePart = slashIndex >= 0 ? pkgName.slice(1, slashIndex) : pkgName.slice(1);
        const namePart = slashIndex >= 0 ? pkgName.slice(slashIndex + 1) : "";
        return `%40${encodeURIComponent(scopePart)}${namePart ? `%2F${encodeURIComponent(namePart)}` : ""}`;
      })()
    : encodeURIComponent(pkgName);
  return `pkg:npm/${encoded}@${version}`;
}

function derivePkgName(lockPath) {
  const marker = "node_modules/";
  const idx = lockPath.lastIndexOf(marker);
  return idx >= 0 ? lockPath.slice(idx + marker.length) : lockPath;
}

const directDeps = new Set(Object.keys(pkg.dependencies || {}));
const directDevDeps = new Set(Object.keys(pkg.devDependencies || {}));

const components = [];
const depEntries = Object.entries(lock.packages || {})
  .filter(([p]) => p !== "")
  .sort(([a], [b]) => a.localeCompare(b));

for (const [lockPath, info] of depEntries) {
  const name = info.name || derivePkgName(lockPath);
  const version = info.version || "0.0.0";
  const purl = buildPurl(name, version);
  const scope = info.optional ? "optional" : info.dev ? "excluded" : "required";
  const component = {
    type: "library",
    "bom-ref": `${purl}#${lockPath}`,
    name,
    version,
    purl,
    scope,
    ...(info.license ? { licenses: [{ expression: info.license }] } : {}),
    ...(info.integrity ? { hashes: sriToCycloneDxHash(info.integrity) } : {}),
    properties: [
      { name: "gurukhojo:lockPath", value: lockPath },
      { name: "gurukhojo:dev", value: String(Boolean(info.dev)) },
      { name: "gurukhojo:optional", value: String(Boolean(info.optional)) },
      {
        name: "gurukhojo:relation",
        value: directDeps.has(name)
          ? "direct-runtime"
          : directDevDeps.has(name)
          ? "direct-dev"
          : "transitive",
      },
    ],
  };
  components.push(component);
}

const lockHash = crypto
  .createHash("sha256")
  .update(fs.readFileSync(path.join(root, "package-lock.json")))
  .digest("hex");

const sbom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  version: 1,
  metadata: {
    tools: [
      {
        vendor: "GuruKhojo",
        name: "scripts/generate-sbom.mjs",
        version: "1.0.0",
      },
    ],
    component: {
      type: "application",
      "bom-ref": `pkg:npm/${pkg.name}@${pkg.version}`,
      name: pkg.name,
      version: pkg.version,
      licenses: pkg.license ? [{ expression: pkg.license }] : [],
      externalReferences: [
        ...(pkg.homepage ? [{ type: "website", url: pkg.homepage }] : []),
        ...(pkg.repository?.url
          ? [{ type: "vcs", url: pkg.repository.url.replace(/^git\+/, "") }]
          : []),
      ],
    },
    properties: [
      { name: "gurukhojo:lockfileSha256", value: lockHash },
      { name: "gurukhojo:totalComponents", value: String(components.length) },
    ],
  },
  components,
};

const output = JSON.stringify(sbom, null, 2) + "\n";
const targetPath = path.join(root, "SBOM.json");

if (CHECK_ONLY) {
  if (!fs.existsSync(targetPath)) {
    console.error("[SBOM ERROR] SBOM.json does not exist. Run: node scripts/generate-sbom.mjs");
    process.exit(1);
  }
  const existing = fs.readFileSync(targetPath, "utf8");
  if (existing !== output) {
    console.error("[SBOM ERROR] SBOM.json is out of sync with package.json / package-lock.json.");
    process.exit(1);
  }
  console.log(`[SBOM OK] SBOM.json matches package-lock.json (${components.length} components, lockSha256=${lockHash.slice(0, 12)}).`);
} else {
  fs.writeFileSync(targetPath, output, "utf8");
  console.log(`[SBOM WRITTEN] ${targetPath} (${components.length} components, lockSha256=${lockHash.slice(0, 12)}).`);
}
