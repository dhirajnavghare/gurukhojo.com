import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Data & Privacy Rights",
  description:
    "Request a copy of your personal data, request account deletion, view your consent history after signing in, or file a privacy grievance.",
  alternates: { canonical: "/data-rights" },
  openGraph: {
    url: "/data-rights",
    title: "Data & Privacy Rights | GuruKhojo",
    description: "Exercise your data access, erasure, and grievance rights on GuruKhojo.",
  },
};

export default function DataRightsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
