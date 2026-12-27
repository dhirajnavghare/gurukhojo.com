# GuruKhojo — Accessibility Report

**Date:** 2026-12-27  
**Standard Targeted:** WCAG 2.2 AA  
**Verification Method:** Automated DOM checks in Playwright Chromium across 11 public routes + source-code accessibility audit across authenticated portal pages.  
**Manual Tooling Caveat:** Screen-reader testing (VoiceOver/NVDA), Firefox/WebKit checks, and axe-core/Lighthouse CLI audits were **not** run locally.

---

## 1. Automated DOM Check Results (Public Routes, Chromium)

| Metric | Before | After |
|---|---|---|
| Unlabeled inputs (`input`/`select`/`textarea`) | `0` | `0` |
| Unnamed buttons (missing text/`aria-label`/`aria-labelledby`) | `0` | `0` |
| Images missing `alt` | `0` | `0` |
| Skipped heading levels | `0` | `0` |
| Horizontal overflows (`1440×900`, `1280×720`, `768×1024`, `375×812`, `812×375` × 6 routes) | `0` | `0` |
| Broken internal links (19 unique) | `0` | `0` |

---

## 2. Accessibility Fixes Applied (Authenticated Portals & Shared Components)

1. **Form Label Associations (`id` + `htmlFor`):**
   - `src/app/admin/governance/page.tsx`: labeled 14 previously unlabeled city/area/hierarchy/request controls.
   - `src/app/admin/trust-safety/page.tsx`: added unique `id`/`htmlFor` bindings across blacklist (`ts-bl-*`), agency (`ts-ag-*`, including restored `ts-ag-staff-limit` & `ts-ag-tutor-limit`), staff (`ts-st-*`), and tutor (`ts-tu-*`) forms.
   - `src/app/auth/page.tsx`: added `id="auth-guardian-contact"` + `htmlFor` + `autoComplete="off"`, plus `autoComplete="tel-national"` and `autoComplete="name"`.
   - `src/app/tutor/wizard/page.tsx`: added `id`/`htmlFor` on `wizard-teaching-mode` and `wizard-class-type`.
   - `src/components/RequirementModal.tsx`: added `autoComplete="name"`, `autoComplete="email"`, and `autoComplete="tel-national"`.
2. **Keyboard Focus Indicators on Custom File Uploads (`sr-only` inputs):**
   - Added `focus-within:ring-2 focus-within:ring-[var(--brand)] focus-within:ring-offset-1` to `<label>` wrappers in:
     - `src/components/RedactionCanvas.tsx`
     - `src/app/tutor/wizard/page.tsx` (profile photo, gov ID, educational doc, subject qualification)
     - `src/app/tutor/profile/page.tsx` (profile photo)
3. **Global Focus Ring Hygiene:**
   - Verified `.gk-input` renders a single crisp focus indicator (`outline: 2px solid transparent`, brand border + subtle box-shadow) instead of double outlines.
4. **Controls, ARIA & Keyboard Escape:**
   - `src/components/AppShell.tsx`: added `aria-label="Sign out"` to workspace sign-out button; notification popover closes on outside `mousedown` and `Escape`; filtered `STAFF` sidebar omits empty section headers.
   - `src/app/admin/page.tsx`: error banner carries `role="alert"` and keyboard-accessible **Retry** button.
   - `src/components/RequirementModal.tsx` & `src/app/auth/page.tsx`: error banners carry `role="alert"`; focusable radio groups and comboboxes (`AutocompleteSelect`) support arrow keys, Enter, and Escape.
5. **Motion & Skip Navigation (Already Present, Preserved):**
   - `@media (prefers-reduced-motion: reduce)` honored in `src/app/globals.css`.
   - Skip-to-main-content link rendered in `src/components/AppShell.tsx`.

---

## 3. Recommended Manual Accessibility Follow-Ups

- Test keyboard-only + VoiceOver/NVDA navigation through `RequirementModal`, `/auth` (including minor Step 3), `/tutor/wizard`, and `RedactionCanvas` drag-redaction workflow (which has external upload fallback for PDFs/non-pointer users).
- Verify color contrast of dark-mode amber/green/red `StatusBadge` variants under an automated axe/Lighthouse scan on staging.
