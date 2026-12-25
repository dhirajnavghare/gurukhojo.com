import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Find Local Tutors",
  description:
    "Search local tutors by subject, board, class level, teaching mode, and area in Nagpur and Amravati. No account required.",
  alternates: { canonical: "/search" },
  openGraph: {
    url: "/search",
    title: "Find Local Tutors | GuruKhojo",
    description:
      "Search local tutors by subject, board, class level, teaching mode, and area.",
  },
};

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
