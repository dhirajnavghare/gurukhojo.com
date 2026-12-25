import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Find Local Tutors",
  description:
    "Browse platform-reviewed tutors in Nagpur and Amravati by subject, board, class, teaching mode, and locality. No login required to search or shortlist.",
  alternates: { canonical: "/search" },
  openGraph: {
    url: "/search",
    title: "Find Local Tutors | GuruKhojo",
    description:
      "Search local tutors by subject, board, class, and locality with zero login required.",
  },
};

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
