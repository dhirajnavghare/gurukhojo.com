import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign In",
  description:
    "Sign in to GuruKhojo using your active verification channel to post tuition requirements, manage tutor profiles, or access your portal.",
  alternates: { canonical: "/auth" },
  robots: { index: false, follow: true },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
