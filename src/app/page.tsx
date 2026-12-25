import type { Metadata } from "next";
import { HomeClient } from "@/components/HomeClient";

export const metadata: Metadata = {
  title: "GuruKhojo — Local Tutor Discovery Platform",
  description:
    "Discover verified local tutors across subjects, boards, and areas in Nagpur and Amravati. Search anonymously without creating an account.",
  alternates: { canonical: "/" },
  openGraph: {
    url: "/",
    title: "GuruKhojo — Local Tutor Discovery Platform",
    description:
      "Discover verified local tutors across subjects, boards, and areas. No account needed to search.",
  },
};

export default function HomePage() {
  return <HomeClient />;
}
