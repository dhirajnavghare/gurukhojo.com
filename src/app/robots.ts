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
      },
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: [
        "/",
        "/search",
        "/privacy",
        "/terms",
        "/disclaimer",
        "/acceptable-use",
        "/intellectual-property",
        "/contact",
        "/data-rights",
      ],
      disallow: ["/admin", "/staff", "/agency", "/tutor", "/student", "/api/"],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
