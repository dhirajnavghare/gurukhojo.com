import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign In with Mobile OTP",
  description:
    "Verify your Indian mobile number with a one-time code to submit tuition requirements or manage your GuruKhojo account.",
  alternates: { canonical: "/auth" },
  openGraph: {
    url: "/auth",
    title: "Sign In with Mobile OTP | GuruKhojo",
    description: "Verify your mobile number to access your GuruKhojo account.",
  },
  robots: { index: false, follow: true },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
