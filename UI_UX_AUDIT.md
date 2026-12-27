# GuruKhojo — UI/UX Audit & Improvements

**Date:** 2026-12-27  
**Viewport Matrix Verified (Chromium):** `1440×900`, `1280×720`, `768×1024`, `375×812`, `812×375` across 6 core routes (`30` viewport checks -> **`0` horizontal overflows**)

---

## 1. Visual & Interaction Verification

- **Single focus ring on inputs & comboboxes:** Verified live on `#hero-subject` (`.gk-input` + `AutocompleteSelect`), which uses `outline: 2px solid transparent` with a single subtle brand `box-shadow` and border color transition — preventing double orange borders shown in earlier screenshots.
- **Dark-mode toggle & persistence:** Toggle button switches `data-theme="dark"` and persists via `localStorage` (`gk_theme`) across full page reload (`afterToggle=dark`, `afterReload=dark`).
- **Streamlined `/auth` `LOGIN` flow:** Existing-account sign-in omits unnecessary registration fields (`Full Name`, `Declared Age`, consent checkbox) and shows a passive legal agreement line; registration/lead-submit flows retain full DPDP disclosures and guardian consent step 3 for minors.
- **Clean navigation & popovers:**
  - `AppShell` workspace Sign Out button carries clear labeling.
  - Filtered `STAFF` sidebar no longer renders empty orphaned section headers.
  - Notification popover closes cleanly on outside click (`mousedown`) and `Escape`.

---

## 2. Destructive Action Safety & Validation Improvements

- Added `window.confirm` safeguards before irreversible or disruptive actions:
  - Admin Trust & Safety: Suspend tutor/agency/staff/student, unblacklist mobile, issue warning, dismiss complaint.
  - Admin Verification Queue: Waitlist tutor.
  - Admin Leads: Reassigning an already `ACCEPTED` or `DEMO_SCHEDULED` lead.
  - Admin Governance: Disabling a city or area.
  - Admin Settings: Rollback, `auth_mode: "DISABLED"`, disabling minor guardian consent, disabling student registration, or disabling any active provider.
  - Staff Redaction Queue: Reject document.
  - Tutor Dashboard: Reject lead offer, close accepted/demo lead.
- Added clear client-side validation messages matching server rules:
  - `auth/page.tsx` & `RequirementModal.tsx`: exact OTP length checks before hitting API; guardian OTP length check; cooldown gating on Step 3 resend/send.
  - `admin/trust-safety/page.tsx` & `agency/page.tsx`: email format and 10-digit Indian mobile validation.
  - `tutor/wizard/page.tsx`: integer `0–70` validation on `years_experience` (aligned with backend).
- Eliminated silent failure states:
  - `admin/page.tsx`: displays KPI/lead alert errors with a **Retry** button and transitions status badge from `Loading…` to `Unavailable` on failure.
  - `admin/trust-safety/page.tsx` & `agency/page.tsx`: report partial source load failures cleanly via alert banner.
  - `admin/governance/page.tsx`: surfaces failed city/area/update requests.
  - `admin/settings/page.tsx`: clears stale `numericDrafts` on save/rollback and reports non-JSON provider test errors.
  - `admin/leads/page.tsx`: resets `confirmReopen` checkbox after reopen and reports actual post-match status in toast.
  - `RequirementModal.tsx`: resets `budgetMin`, `budgetMax`, and `classFrequency` every time modal opens.
  - `tutor/page.tsx`: disables `Accept Lead` / `Reject Lead` when offer countdown hits `00:00` (`"Offer Expired"`).

---

## 3. Known Minor UX Trade-Off

- **Dark-mode reload flash (FOUC):** Because `data-theme="dark"` is applied in `AppShell.tsx`'s `useEffect` (intentionally avoiding adding inline theme-boot scripts under strict CSP), users in dark mode may experience a brief light frame before hydration completes. Documented in `TECHNICAL_DEBT.md`.
- **Empty search screen when no DB/tutors:** Properly renders an actionable empty state ("No tutors matched those filters") with `Reset Filters` and `Post Your Requirement` buttons.
