import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://gurukhojo.com";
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
