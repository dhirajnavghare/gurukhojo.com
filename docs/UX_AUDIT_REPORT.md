# GuruKhojo — UI/UX, Accessibility & Usability Audit Report

**Audit Date:** 2026-12-25  
**Target Users:** Non-technical Indian parents, students, tutors, agency staff, elderly visitors, mobile-first users  
**Branch:** `test`

---

## 1. Usability & Microcopy Issues Found and Fixed

| Severity | Location | Problem & Root Cause | User Impact | Fix Implemented |
|---|---|---|---|---|
| **High** | `src/app/tutors/[id]/page.tsx` | Raw spec text shown publicly (`"(Blueprint §10, Invariant #10)"`, `"Composite Score"`, `"Response Rate (40%)"`, `"Subjects & Levels (Locked Post-Approval)"`, `"Service Areas (Names Only — No Coordinates)"`) | Confuses parents/students with internal engineering jargon; weakens trust | Rewrote in plain Indian English (`"Match Score"`, `"Replies on Time"`, `"Requests Accepted"`, `"Profile Complete"`, `"Subjects & Classes Taught"`, `"Areas Covered"`, warm anti-spam privacy notice) |
| **High** | `src/app/search/page.tsx` | Internal badges/jargon (`"0.5× Penalty"`, `"Busy (24h)"`, `"Post Req (Pool Match)"`, `"Sort: Composite Score"`, `"Response (40%)"`, raw `"Coordinates (lat/lng)..."`) and raw enum labels (`OFFLINE`, `BOTH`, `SINGLE`, `GROUP`) | Non-technical families misunderstand `"0.5× Penalty"` or `"SINGLE"` | Replaced with `"Slow Replies"`, `"Busy Right Now"`, `"Send Request Nearby"`, `"Sort: Best Match"`, `"Replies on Time"`, `"Accepted"`, `"Profile"`, added `formatTeachingMode()` & `formatClassType()` in `src/lib/types.ts`, friendly location privacy note |
| **High** | `src/components/RequirementModal.tsx` | Missing `Escape` key handler; form `<label>` tags not wired to inputs via `htmlFor`/`id`; missing `inputMode="numeric"`/`autoComplete="one-time-code"` on OTP field; jargon (`"Area (Name only — coords hidden)"`) | Keyboard/screen-reader users trapped in dialog or unable to click labels; mobile OTP keypad harder to use | Added `Escape` handler, wired `htmlFor`/`id` across inputs/selects, added `inputMode="numeric"` & `autoComplete="one-time-code"`, simplified labels (`"Area / Locality"`, `"Student's Age"`, `"Class Mode"`) |
| **High** | `src/app/search/page.tsx` (Compare Modal) | Missing `Escape` key handler on Compare dialog; raw enum values in table | Keyboard users unable to dismiss modal easily | Added `Escape` listener, formatted mode/class/availability in plain English |
| **Medium** | `src/app/auth/page.tsx` | Password/forgot/reset/purpose inputs lacked `htmlFor`/`id` and `autoComplete` hints; jargon `"Purpose: Student — Submit Requirement"` | Hurts screen-reader navigation, password managers, and first-time user comprehension | Added `htmlFor`/`id` + `autoComplete`, changed labels to `"What would you like to do?"`, `"Student / Parent — Find a Tutor"`, `"Tutor — Join GuruKhojo"` |
| **Medium** | `src/components/StatusBadge.tsx`, `src/components/KpiCard.tsx`, `src/components/AppShell.tsx` | `text-[10px]`/`text-[11px]` micro-type and `<44px` mobile menu / theme icon targets | Harder to read for elderly/mobile users; harder to tap accurately on phones | Bumped `StatusBadge` & `KpiCard` labels to `text-xs`, header city subtitle to `text-xs`, theme toggle to `w-10 h-10`, mobile menu button to `min-w-[44px] min-h-[44px]`, bookmark/close buttons to `p-2` |
| **Medium** | `src/app/admin/page.tsx` | Raw DB note `"[ESCALATED] in admin_notes"` and env variable `"CLAMAV_HOST unset"` shown on dashboard | Unclear even for non-engineering operations staff | Replaced with `"Waiting over 4 hours · Needs attention"`, `"Automated virus scanner off"`, and `"Lightweight single-server checks (no external metrics server)"` |
| **Low** | `src/app/tutor/wizard/page.tsx` | `"uploaded (routed for redaction)"` | Sounds alarming/technical to tutors | Replaced with `"uploaded (queued for safety review)"` |
| **Low** | `src/app/tutors/[id]/page.tsx` | Avatar initials used `.split(" ")` without `.filter(Boolean)` | Extra spaces could yield blank initial slot | Switched to `.split(/\s+/).filter(Boolean).slice(0, 2)` with `"T"` fallback |

---

## 2. Accessibility Assessment (WCAG 2.2 AA)
- **Verified in code:**
  - Skip-to-main-content links in both public and workspace layouts (`src/components/AppShell.tsx`).
  - Global visible `:focus-visible` ring (`2px solid var(--brand)`) and `@media (prefers-reduced-motion: reduce)` (`src/app/globals.css`).
  - `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, and `Escape` dismissal on `RequirementModal` and Compare modal.
  - `aria-label` on icon-only controls (theme toggle, mobile menu, bookmark, close).
  - Semantic `htmlFor`/`id` + `autoComplete` wired in `RequirementModal` and `auth/page.tsx`.
  - Dark-mode tokens defined cleanly in `globals.css`.
- **Remaining accessibility gaps (recommended follow-up):**
  - Some portal forms (`agency/staff`, `agency/page`, `agency/onboarding`, `student/page`, `admin/trust-safety`) still have `<input>` elements without explicit `htmlFor`/`id` pairings.
  - Live automated axe-core contrast & focus-trap checks were **not run** in a live browser (see Section 3).

---

## 3. Browser & Visual Testing Status (Honest Disclosure)
- **Before/After Screenshots & Live Responsive Viewport Testing:** **NOT COMPLETED.**  
  The browser subagent could not connect to Google Chrome (`Could not find DevToolsActivePort ... ENOENT` — Chrome remote debugging is disabled in this environment). Per workspace safety rules, Chrome was not forcefully launched or bypassed.
- **To run a full visual desktop (`1440×900`) & mobile (`375×812`) screenshot pass:**
  1. Open Chrome and enable remote debugging at `chrome://inspect/#remote-debugging`.
  2. Re-run the browser UX audit against `https://qa.gurukhojo.com` (or local `npm run dev`).
- **Static Responsive Guards Verified:** `overflow-x: hidden` on `html, body`, `.gk-table-wrap` scrollable containers, responsive `grid-cols-1 sm:grid-cols-2 lg:grid-cols-*` layouts, `min-w-[44px] min-h-[44px]` mobile hamburger button, `max-h-[92vh] overflow-y-auto` modals.

---

## 4. Performance & SEO Check
- **Performance:** `images: { unoptimized: true }` (Hostinger shared-hosting compatible), `89/89` static pages pre-rendered cleanly, bounded LRU search caching (`60s`) with `Cache-Control` headers on `/search/tutors`, `/search/data`, and `/search/tutors/[id]`.
- **SEO:** Unique titles, canonical URLs, Open Graph tags on public routes, JSON-LD (`WebSite` + `FAQPage`) on `/`, dynamic `robots.ts` / `sitemap.ts` (auto-`noindex` on staging).

---

## 5. Automated Verification Results
- `npm run quality-gate`: **PASS**
  - `npm audit --audit-level=high`: **0 vulnerabilities**
  - `tsc --noEmit` (typecheck & lint): **0 errors**
  - `npm run test:unit`: **45/45 PASS** (added unit assertions for `formatTeachingMode` and `formatClassType`)
  - `npm run test:e2e:coverage`: **27/27 routes covered**
  - `db:migrate:dry`: **13 migrations** (`001`, `003`–`014`)
  - `db:verify:static`: **PASS** (`v014`: 42 tables, 2 views, 8 triggers)
  - `db:seed:dry`: **PASS** (`22` statements)
  - `next build`: **PASS** (**89/89 static pages**)

---

## 6. Remaining Recommendations
1. Enable Chrome remote debugging (or run Playwright locally/in CI) to capture before/after screenshots across `320px`, `375px`, `768px`, `1280px`, and `1440px` and run axe-core contrast checks.
2. Wire explicit `htmlFor`/`id` attributes on the remaining portal forms (`agency/*`, `student/page.tsx`, `admin/trust-safety/page.tsx`).
3. Replace remaining `py-1 px-2 text-[11px]` table action buttons inside Admin/Agency panels with `py-1.5 px-2.5 text-xs` for even easier mobile/tablet tapping.
4. Keep the `NEXT_PUBLIC_CONTACT_EMAIL` / operator details updated so `/contact` shows real support details to families and elderly users.
