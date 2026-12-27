export type AppEnv = "production" | "staging" | "development";

function parseAppEnv(raw: string | undefined): AppEnv | null {
  const v = (raw || "").trim().toLowerCase();
  if (v === "production" || v === "prod") return "production";
  if (v === "staging" || v === "qa" || v === "preview") return "staging";
  if (v === "development" || v === "dev" || v === "local") return "development";
  return null;
}

/**
 * Resolve runtime environment explicitly without relying solely on NODE_ENV
 * (since `next build` / `next start` always set NODE_ENV="production" even on staging).
 * Pure function also directly unit-testable via Node `--test`.
 */
export function resolveAppEnv(vars: {
  APP_ENV?: string;
  NEXT_PUBLIC_APP_ENV?: string;
  NEXT_PUBLIC_SITE_URL?: string;
  NODE_ENV?: string;
}): AppEnv {
  const explicit = parseAppEnv(vars.APP_ENV) ?? parseAppEnv(vars.NEXT_PUBLIC_APP_ENV);
  if (explicit) return explicit;

  if (vars.NEXT_PUBLIC_SITE_URL) {
    try {
      const host = new URL(vars.NEXT_PUBLIC_SITE_URL).hostname.toLowerCase();
      if (host.startsWith("qa.") || host.startsWith("staging.") || host.startsWith("preview.")) {
        return "staging";
      }
      if (host === "localhost" || host === "127.0.0.1") {
        return "development";
      }
    } catch {
      // Fall through safely
    }
  }

  if (vars.NODE_ENV === "development") return "development";
  return "production";
}

export function getAppEnv(): AppEnv {
  return resolveAppEnv({
    APP_ENV: process.env.APP_ENV,
    NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NODE_ENV: process.env.NODE_ENV,
  });
}

export function isProductionEnv(): boolean {
  return getAppEnv() === "production";
}

export function isStagingEnv(): boolean {
  return getAppEnv() === "staging";
}

/** Client/UI-safe guard: mock/preview UX is strictly forbidden in production builds. */
export function isPreviewModeEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true"
  );
}

/**
 * Canonical base URL for SEO metadata, sitemap, agent discovery, and email/SMS deep-links.
 * Automatically resolves staging (`qa.gurukhojo.com`) when APP_ENV=staging even if
 * NEXT_PUBLIC_SITE_URL was omitted, and strips any trailing slash.
 */
export function getSiteUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin + parsed.pathname.replace(/\/+$/, "");
      }
    } catch {
      // Fall through to environment default
    }
  }
  return isStagingEnv() ? "https://qa.gurukhojo.com" : "https://gurukhojo.com";
}
