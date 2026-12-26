import type { Metadata } from "next";
import { HomeClient } from "@/components/HomeClient";
import { getSiteUrl } from "@/lib/env";
import { getPublicContact, getSameAsLinks } from "@/lib/agent-markdown";

export const metadata: Metadata = {
  title: "GuruKhojo — Local Tutor Discovery Platform",
  description:
    "Discover platform-reviewed local tutors across subjects, boards, and areas in Nagpur and Amravati. Search anonymously without creating an account.",
  alternates: { canonical: "/" },
  openGraph: {
    url: "/",
    title: "GuruKhojo — Local Tutor Discovery Platform",
    description:
      "Discover platform-reviewed local tutors across subjects, boards, and areas. No account needed to search.",
  },
};

function buildStructuredData() {
  const siteUrl = getSiteUrl();
  const { email, phone } = getPublicContact();
  const sameAs = getSameAsLinks();

  const contactPoint = {
    "@type": "ContactPoint",
    contactType: "customer support",
    url: `${siteUrl}/contact`,
    areaServed: "IN",
    availableLanguage: ["en-IN", "hi", "mr"],
    ...(email ? { email } : {}),
    ...(phone ? { telephone: phone } : {}),
  };

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${siteUrl}/#organization`,
        name: "GuruKhojo",
        url: siteUrl,
        logo: `${siteUrl}/logo.png`,
        description:
          "Independent privacy-first local tutor discovery platform serving Nagpur and Amravati, Maharashtra, India.",
        areaServed: [
          { "@type": "City", name: "Nagpur", addressRegion: "Maharashtra", addressCountry: "IN" },
          { "@type": "City", name: "Amravati", addressRegion: "Maharashtra", addressCountry: "IN" },
        ],
        ...(email ? { email } : {}),
        ...(phone ? { telephone: phone } : {}),
        contactPoint: [contactPoint],
        sameAs,
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: "GuruKhojo",
        url: siteUrl,
        publisher: { "@id": `${siteUrl}/#organization` },
        description:
          "Independent individual-operated local tutor discovery platform serving Nagpur and Amravati, Maharashtra, India.",
        inLanguage: "en-IN",
        potentialAction: {
          "@type": "SearchAction",
          target: `${siteUrl}/search?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "Service",
        "@id": `${siteUrl}/#service`,
        name: "Local Tutor Discovery & Requirement Matching",
        serviceType: "Educational tutor directory and matching",
        provider: { "@id": `${siteUrl}/#organization` },
        areaServed: [
          { "@type": "City", name: "Nagpur" },
          { "@type": "City", name: "Amravati" },
        ],
        description:
          "Anonymous tutor browsing and privacy-preserving requirement submission for CBSE, ICSE, and Maharashtra State Board learners.",
        url: `${siteUrl}/search`,
      },
      {
        "@type": "ItemList",
        "@id": `${siteUrl}/#subjects`,
        name: "Core Tutoring Subjects",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Mathematics", url: `${siteUrl}/search?q=Mathematics` },
          { "@type": "ListItem", position: 2, name: "Science", url: `${siteUrl}/search?q=Science` },
          { "@type": "ListItem", position: 3, name: "English", url: `${siteUrl}/search?q=English` },
          { "@type": "ListItem", position: 4, name: "Physics", url: `${siteUrl}/search?q=Physics` },
          { "@type": "ListItem", position: 5, name: "Chemistry", url: `${siteUrl}/search?q=Chemistry` },
          { "@type": "ListItem", position: 6, name: "Biology", url: `${siteUrl}/search?q=Biology` },
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${siteUrl}/#faq`,
        mainEntity: [
          {
            "@type": "Question",
            name: 'What does "Verified Tutor" mean on GuruKhojo?',
            acceptedAnswer: {
              "@type": "Answer",
              text: "It means our team reviewed the tutor's submitted qualification documents and onboarding details before listing them. It is a platform review — not a government accreditation or police background check.",
            },
          },
          {
            "@type": "Question",
            name: "Do I need an account to search for tutors?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "No. Browsing, filtering, and shortlisting up to 3 tutors work without signing in. One-time code verification is requested only when submitting a tuition requirement.",
            },
          },
          {
            "@type": "Question",
            name: "How are tuition fees handled?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "GuruKhojo does not collect tuition fees or charge pay-to-play coins right now. Families and tutors agree on fees, trial classes, and schedules directly.",
            },
          },
        ],
      },
    ],
  };
}

export default function HomePage() {
  return (
    <>
      <script type="application/ld+json">{JSON.stringify(buildStructuredData()).replace(/</g, "\\u003c")}</script>
      <HomeClient />
    </>
  );
}
