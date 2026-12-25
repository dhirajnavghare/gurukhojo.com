import type { Metadata } from "next";
import { HomeClient } from "@/components/HomeClient";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://gurukhojo.com";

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

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "GuruKhojo",
      url: siteUrl,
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
      "@type": "FAQPage",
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

export default function HomePage() {
  return (
    <>
      <script type="application/ld+json">{JSON.stringify(structuredData)}</script>
      <HomeClient />
    </>
  );
}
