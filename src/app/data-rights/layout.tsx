import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Data & Privacy Rights",
  description:
    "Review your privacy consents and submit data access, erasure, or grievance requests on GuruKhojo under the DPDP Act 2023.",
  alternates: { canonical: "/data-rights" },
  openGraph: {
    url: "/data-rights",
    title: "Data & Privacy Rights | GuruKhojo",
    description:
      "Submit data access, deletion, or grievance requests on GuruKhojo.",
  },
};

export default function DataRightsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
