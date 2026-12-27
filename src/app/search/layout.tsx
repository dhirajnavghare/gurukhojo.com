import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Find Local Tutors",
  description:
    "Browse platform-reviewed tutors in Nagpur and Amravati by subject, board, class, teaching mode, and locality. No login required to search or shortlist.",
  path: "/search",
  ogTitle: "Find Local Tutors | GuruKhojo",
  ogDescription:
    "Search local tutors by subject, board, class, and locality with zero login required.",
});

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
