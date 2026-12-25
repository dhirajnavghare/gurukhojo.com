import type { MetadataRoute } from "next";
import { isProductionEnv } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://gurukhojo.com";

  // Block search engine indexing on staging (qa.gurukhojo.com) & non-production environments
  if (!isProductionEnv()) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
        other: {
          "Content-Signal": "search=no, ai-train=no",
        },
      },
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: [
        "/",
        "/search",
        "/about",
        "/privacy",
        "/terms",
        "/disclaimer",
        "/acceptable-use",
        "/intellectual-property",
        "/contact",
        "/data-rights",
        "/llms.txt",
        "/index.md",
        "/.well-known/mcp/server-card.json",
      ],
      disallow: ["/admin", "/staff", "/agency", "/tutor", "/student", "/api/"],
      other: {
        "Content-Signal": "search=yes, ai-train=no",
      },
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
