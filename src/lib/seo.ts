import type { Metadata } from "next";

export const SITE_OG_IMAGE = {
  url: "/logo.png",
  width: 512,
  height: 360,
  alt: "GuruKhojo",
} as const;

export function buildPageMetadata(input: {
  title: string;
  description: string;
  path: string;
  ogTitle?: string;
  ogDescription?: string;
}): Metadata {
  const ogTitle = input.ogTitle ?? input.title;
  const ogDescription = input.ogDescription ?? input.description;
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical: input.path },
    openGraph: {
      type: "website",
      locale: "en_IN",
      siteName: "GuruKhojo",
      url: input.path,
      title: ogTitle,
      description: ogDescription,
      images: [SITE_OG_IMAGE],
    },
    twitter: {
      card: "summary",
      title: ogTitle,
      description: ogDescription,
      images: [SITE_OG_IMAGE.url],
    },
  };
}
