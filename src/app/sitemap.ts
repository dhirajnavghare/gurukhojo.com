import type { MetadataRoute } from "next";
import { isProductionEnv } from "@/lib/env";

export default function sitemap(): MetadataRoute.Sitemap {
  if (!isProductionEnv()) {
    return [];
  }
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://gurukhojo.com";
  const routes = [
    "",
    "/search",
    "/about",
    "/privacy",
    "/terms",
    "/disclaimer",
    "/acceptable-use",
    "/intellectual-property",
    "/contact",
    "/data-rights",
  ];
  const now = new Date();
  return routes.map((route) => ({
    url: `${siteUrl}${route}`,
    lastModified: now,
    changeFrequency: route === "" || route === "/search" ? "weekly" : "monthly",
    priority: route === "" ? 1 : route === "/search" ? 0.9 : 0.4,
  }));
}
