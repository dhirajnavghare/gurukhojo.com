import React from "react";
import Link from "next/link";
import { Mail, Phone, MapPin, Clock, AlertCircle } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";

export const metadata = {
  title: "Contact & Grievance Redressal",
  description: "Operator contact details and grievance redressal channel for GuruKhojo.",
  alternates: { canonical: "/contact" },
  openGraph: {
    url: "/contact",
    title: "Contact & Grievance Redressal | GuruKhojo",
    description: "Operator contact details and grievance redressal channel for GuruKhojo.",
  },
};

export default function ContactPage() {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  const phone = process.env.NEXT_PUBLIC_CONTACT_PHONE;
  const operatorName = process.env.NEXT_PUBLIC_OPERATOR_NAME;
  const city = process.env.NEXT_PUBLIC_OPERATOR_CITY;
  const configured = Boolean(email && operatorName && city);

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader
        title="Contact & Grievance Redressal"
        description="Published for transparency, consumer grievances, privacy requests, and content takedowns."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Contact & Grievance" }]}
      />

      {!configured && (
        <div className="rounded-xl bg-[var(--amber-light)]/75 border border-[var(--amber)]/30 p-4 text-xs text-[var(--dark3)] flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
          <div>
            <strong>Operator action required before launch:</strong> Set <code>NEXT_PUBLIC_CONTACT_EMAIL</code>, <code>NEXT_PUBLIC_OPERATOR_NAME</code>, and <code>NEXT_PUBLIC_OPERATOR_CITY</code> in Hostinger hPanel environment variables. Do not publish fake addresses, phone numbers, or registration numbers.
          </div>
        </div>
      )}

      <div className="gk-card p-6 space-y-5 text-sm text-[var(--dark3)]">
        <div className="flex items-start gap-3">
          <Mail className="w-4 h-4 text-[var(--brand)] mt-0.5 shrink-0" />
          <div>
            <div className="font-bold text-[var(--dark)]">Grievance / Support Email</div>
            <div className="font-mono mt-0.5">
              {email ? (
                <a href={`mailto:${email}`} className="text-[var(--brand)] underline">
                  {email}
                </a>
              ) : (
                <span className="font-sans text-[var(--mid)]">
                  Support email not configured yet — please use the{" "}
                  <Link href="/data-rights" className="text-[var(--brand)] underline font-semibold">
                    Privacy &amp; Grievance form
                  </Link>
                  .
                </span>
              )}
            </div>
          </div>
        </div>

        {phone && (
          <div className="flex items-start gap-3">
            <Phone className="w-4 h-4 text-[var(--brand)] mt-0.5 shrink-0" />
            <div>
              <div className="font-bold text-[var(--dark)]">Phone / Helpline</div>
              <div className="font-mono mt-0.5">
                <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="text-[var(--brand)] underline">
                  {phone}
                </a>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-start gap-3">
          <MapPin className="w-4 h-4 text-[var(--brand)] mt-0.5 shrink-0" />
          <div>
            <div className="font-bold text-[var(--dark)]">Operator Identity &amp; Location</div>
            <div className="mt-0.5">
              {operatorName || "GuruKhojo Independent Operator"} — Individual Operator (Unregistered Sole Proprietor)<br />
              {city || "Nagpur & Amravati, Maharashtra, India"}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <Clock className="w-4 h-4 text-[var(--brand)] mt-0.5 shrink-0" />
          <div>
            <div className="font-bold text-[var(--dark)]">Response Targets &amp; Grievance Escalation</div>
            <p className="mt-0.5 leading-relaxed">
              In alignment with the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021 (as amended): complaint acknowledgement within <strong>24 hours</strong>; general grievance resolution within <strong>7 days</strong>; complaints seeking removal of prohibited content under Rule 3(1)(b) within <strong>36 hours</strong>; sensitive impersonation/intimate-imagery complaints within <strong>2 hours</strong>; and valid court or government orders within <strong>3 hours</strong>. If you are dissatisfied with a grievance outcome under applicable IT Rules, you may appeal to the central government&apos;s Grievance Appellate Committee (GAC) within 30 days under Rule 3A. For personal data access, correction, or erasure requests, use the{" "}
              <Link href="/data-rights" className="text-[var(--brand)] underline font-semibold">
                Data &amp; Privacy Rights page
              </Link>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
