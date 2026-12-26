import React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { DEFAULT_GITHUB_URL } from "@/lib/agent-markdown";

export const metadata = {
  title: "Intellectual Property Notice",
  description: "Unregistered brand disclosure, original content rules, and third-party attributions.",
  alternates: { canonical: "/intellectual-property" },
  openGraph: {
    url: "/intellectual-property",
    title: "Intellectual Property Notice | GuruKhojo",
    description: "Unregistered brand disclosure, original content rules, and third-party attributions.",
  },
};

export default function IntellectualPropertyPage() {
  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Intellectual Property & Brand Notice"
        description="Transparent ownership, unregistered brand disclosure, and open-source attributions."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "IP & Brand Notice" }]}
      />

      <div className="gk-card p-6 space-y-4 text-sm text-[var(--dark3)] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">1. Unregistered Brand Status</h2>
          <p>
            &ldquo;GuruKhojo&rdquo; and the accompanying logo on gurukhojo.com are used as an unregistered brand by an independent individual operator in India. No claim of registered trademark (®) status is made, and owning a domain name does not by itself grant statutory trademark registration rights under the Trade Marks Act, 1999.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">2. Originality &amp; Copyright</h2>
          <p>
            Original text, layout, source code, and graphics authored for this platform belong to their respective creator under the Copyright Act, 1957. Platform source code is licensed under the{" "}
            <a
              href="https://www.gnu.org/licenses/agpl-3.0.html"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--brand)] underline font-semibold"
            >
              GNU Affero General Public License v3.0 (AGPL-3.0-only)
            </a>{" "}
            (see the repository{" "}
            <a
              href={DEFAULT_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--brand)] underline font-semibold"
            >
              <code>LICENSE</code> file
            </a>
            ). The &ldquo;GuruKhojo&rdquo; name, logo, and user data are excluded from that software license. Third-party names (such as CBSE, ICSE, JEE, NEET, or State Board) are used solely in a descriptive, nominative manner to identify educational categories and imply no affiliation or endorsement.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">3. Open-Source Software &amp; Font Attributions</h2>
          <p>
            Third-party libraries, fonts, and datasets remain the property of their respective copyright holders and are distributed under their own licenses:
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>Next.js, React &amp; React DOM</strong> — MIT License.</li>
            <li><strong>Tailwind CSS</strong> — MIT License.</li>
            <li><strong>Lucide Icons (<code>lucide-react</code>)</strong> — ISC License.</li>
            <li><strong>Inter Font</strong> — SIL Open Font License 1.1 (via <code>next/font/google</code>).</li>
            <li><strong>mysql2</strong> — MIT License.</li>
            <li><strong>Nodemailer</strong> — MIT-0 License (MIT No Attribution).</li>
            <li>
              <strong>caniuse-lite</strong> (transitive dependency of Next.js, by Ben Briggs / Can I Use) —{" "}
              <a
                href="https://creativecommons.org/licenses/by/4.0/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--brand)] underline font-semibold"
              >
                CC-BY-4.0
              </a>
              .
            </li>
            <li><strong>Optional Next.js image-processing packages</strong> — <code>sharp</code> (Apache-2.0) and optional platform <code>@img/sharp-libvips-*</code> binaries (LGPL-3.0-or-later).</li>
          </ul>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">4. Copyright / Trademark Takedown Requests</h2>
          <p>
            If you believe any name, logo, image, or text on this website infringes your copyright or trademark rights, please notify the operator via the{" "}
            <Link href="/contact" className="text-[var(--brand)] underline font-semibold">
              Contact &amp; Grievance page
            </Link>{" "}
            with proof of ownership and the specific URL so it can be promptly reviewed, modified, or removed.
          </p>
        </section>
      </div>
    </div>
  );
}
