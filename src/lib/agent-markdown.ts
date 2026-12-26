/**
 * Shared public-facing site metadata and Markdown summary for AI agents.
 * Strictly reads real env vars (never fabricates fake phone numbers, emails, or social profiles).
 */

import { getSiteUrl } from "@/lib/env";

export const SITE_URL = getSiteUrl();
export const DEFAULT_GITHUB_URL = "https://github.com/dhirajnavghare/gurukhojo.com";

export const AGENT_LINK_HEADER = [
  '</llms.txt>; rel="llms-txt"; type="text/plain"',
  '</index.md>; rel="alternate"; type="text/markdown"',
  '</.well-known/mcp/server-card.json>; rel="describedby"; type="application/json"',
].join(", ");

export function getPublicContact() {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || "";
  const phone = process.env.NEXT_PUBLIC_CONTACT_PHONE?.trim() || "";
  const operatorName = process.env.NEXT_PUBLIC_OPERATOR_NAME?.trim() || "";
  const city = process.env.NEXT_PUBLIC_OPERATOR_CITY?.trim() || "";
  return { email, phone, operatorName, city };
}

export function getSameAsLinks(): string[] {
  const raw = process.env.NEXT_PUBLIC_SOCIAL_LINKS || "";
  const parsed = raw
    .split(",")
    .map((u) => u.trim())
    .filter((u) => u.startsWith("https://"));
  return Array.from(new Set([...parsed, DEFAULT_GITHUB_URL]));
}

export function buildLlmsTxt(): string {
  const siteUrl = getSiteUrl();
  const { email, phone } = getPublicContact();
  const contactLines = [
    `- Contact & Grievance: ${siteUrl}/contact`,
    ...(email ? [`- Email: ${email}`] : []),
    ...(phone ? [`- Telephone: ${phone}`] : []),
  ];

  return `# GuruKhojo

> Privacy-first local tutor discovery platform serving Nagpur and Amravati, Maharashtra, India. Families browse platform-reviewed tutors without logging in; contact details are kept private until a tutor accepts a tuition requirement.

Note: "Verified Tutor" indicates GuruKhojo platform onboarding review of submitted qualification documents — not a government accreditation or police background check.

## Key Pages

- [Home](${siteUrl}/): Overview, search launcher, how it works, and FAQs
- [Find Tutors](${siteUrl}/search): Filter tutors by subject, board, class, teaching mode, and locality
- [About GuruKhojo](${siteUrl}/about): Mission, coverage areas, verification approach, and platform disclosures
- [Sign In / Register](${siteUrl}/auth): One-time code verification for students, parents, and tutors
- [Data & Privacy Rights](${siteUrl}/data-rights): Consent history, access/erasure requests, and grievances

## Trust, Legal & Contact

${contactLines.join("\n")}
- [Privacy Policy](${siteUrl}/privacy)
- [Terms of Use](${siteUrl}/terms)
- [Disclaimer](${siteUrl}/disclaimer)
- [Acceptable Use Policy](${siteUrl}/acceptable-use)
- [IP & Brand Notice](${siteUrl}/intellectual-property)
- [Source Code (AGPL-3.0-only)](${DEFAULT_GITHUB_URL})

## Machine-Readable Resources

- [Markdown Homepage](${siteUrl}/index.md): Concise Markdown version of the homepage (also served at \`/\` for \`Accept: text/markdown\`)
- [MCP Server Card](${siteUrl}/.well-known/mcp/server-card.json): Read-only discovery MCP metadata (SEP-1649)
- [Sitemap](${siteUrl}/sitemap.xml): Public URL index
- [Robots Policy](${siteUrl}/robots.txt): Crawler rules and Content-Signal directives
`;
}

export function buildHomepageMarkdown(): string {
  const siteUrl = getSiteUrl();
  const { email, phone } = getPublicContact();
  const contactSection = [
    `- Contact & Grievance page: ${siteUrl}/contact`,
    ...(email ? [`- Email: [${email}](mailto:${email})`] : []),
    ...(phone ? [`- Phone: [${phone}](tel:${phone})`] : []),
    `- Data & Privacy Rights: ${siteUrl}/data-rights`,
  ].join("\n");

  return `# GuruKhojo — Local Tutor Discovery Platform

Find platform-reviewed local tutors across subjects, boards, and areas in **Nagpur and Amravati, Maharashtra, India**. Search anonymously without creating an account.

## How It Works

### For Students & Parents
1. **Browse anonymously:** Filter tutors by subject, board, class, and area with no login required. Shortlist up to 3 tutors in your browser.
2. **Post a requirement via one-time code:** Verify your email or mobile number only when ready to request a tutor. Students under 18 require parent/guardian verification consent.
3. **Connect after acceptance:** Phone numbers and emails stay private until a tutor accepts your request — preventing spam calls.

### For Tutors
1. **Register with one-time code:** List subjects, boards, Nagpur/Amravati localities, and home/online teaching mode.
2. **Complete platform review:** Submit qualification documents before appearing in public search.
3. **Receive matched enquiries:** Respond within the active response window and agree tuition fees directly with families.

## Core Subjects
- Mathematics (Class 1–12 · CBSE, ICSE & Maharashtra State Board)
- Science (Class 5–10 · Concept building & board exam prep)
- English (Grammar, comprehension & writing skills)
- Physics (Class 11–12 · Numericals, mechanics & practicals)
- Chemistry (Class 11–12 · Organic, inorganic & physical)
- Biology (Class 9–12 · Botany, zoology & NCERT mastery)

## Frequently Asked Questions

**What does "Verified Tutor" mean on GuruKhojo?**  
Our team reviewed the tutor's submitted qualification documents and onboarding details before listing them. It is a platform review — not a government accreditation or police background check.

**Do I need an account to search for tutors?**  
No. Browsing, filtering, and shortlisting up to 3 tutors work without signing in.

**How are tuition fees handled?**  
GuruKhojo does not collect tuition fees or charge pay-to-play coins right now. Families and tutors agree on fees, trial classes, and schedules directly.

## Links
- [Find Tutors](${siteUrl}/search)
- [About GuruKhojo](${siteUrl}/about)
- [Sign In / Become a Tutor](${siteUrl}/auth)
- [Privacy Policy](${siteUrl}/privacy)
- [Terms of Use](${siteUrl}/terms)
- [Disclaimer](${siteUrl}/disclaimer)
- [Acceptable Use](${siteUrl}/acceptable-use)
- [IP & Brand Notice](${siteUrl}/intellectual-property)
- [Source Code (AGPL-3.0-only)](${DEFAULT_GITHUB_URL})

## Contact
${contactSection}
`;
}
