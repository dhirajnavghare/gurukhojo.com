import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Data & Privacy Rights",
  description:
    "Review your privacy consents and submit data access, erasure, or grievance requests on GuruKhojo under the DPDP Act 2023.",
  path: "/data-rights",
  ogTitle: "Data & Privacy Rights | GuruKhojo",
  ogDescription: "Submit data access, deletion, or grievance requests on GuruKhojo.",
});

export default function DataRightsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
