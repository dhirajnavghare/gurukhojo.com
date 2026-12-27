"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  FileWarning,
  Globe,
  Home,
  LayoutDashboard,
  Layers,
  Lock,
  LogOut,
  Menu,
  Moon,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  UserCheck,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { ROLE_META, useRole } from "@/lib/role-context";
import { isPreviewModeEnabled } from "@/lib/env";
import type { UserRole } from "@/lib/types";

interface NavItem {
  label: string;
  href?: string;
  icon?: React.ReactNode;
  badge?: string;
}

const ROLE_NAV: Record<UserRole, NavItem[]> = {
  PUBLIC: [
    { label: "Marketplace" },
    { label: "Home", href: "/", icon: <Home className="w-4 h-4" /> },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "Become a Tutor", href: "/auth?purpose=REGISTRATION&next=/tutor/wizard", icon: <UserCheck className="w-4 h-4" /> },
    { label: "Sign In", href: "/auth", icon: <Smartphone className="w-4 h-4" /> },
  ],
  STUDENT: [
    { label: "Student Portal" },
    { label: "Home", href: "/", icon: <Home className="w-4 h-4" /> },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "My Requirements", href: "/student", icon: <Layers className="w-4 h-4" /> },
    { label: "Sign In / Session", href: "/auth", icon: <Smartphone className="w-4 h-4" /> },
    { label: "Privacy & Rights" },
    { label: "Data & Privacy", href: "/data-rights", icon: <ShieldCheck className="w-4 h-4" /> },
    { label: "Privacy Policy", href: "/privacy", icon: <Lock className="w-4 h-4" /> },
  ],
  TUTOR: [
    { label: "Tutor Workspace" },
    { label: "My Dashboard", href: "/tutor", icon: <LayoutDashboard className="w-4 h-4" /> },
    { label: "Profile Wizard", href: "/tutor/wizard", icon: <UserCheck className="w-4 h-4" /> },
    { label: "Edit Profile", href: "/tutor/profile", icon: <UserCog className="w-4 h-4" /> },
    { label: "Busy Schedule", href: "/tutor/schedule", icon: <CalendarClock className="w-4 h-4" /> },
    { label: "Marketplace" },
    { label: "Public Search", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "Data & Privacy", href: "/data-rights", icon: <ShieldCheck className="w-4 h-4" /> },
  ],
  AGENCY_ADMIN: [
    { label: "Agency Portal" },
    { label: "Overview & Roster", href: "/agency", icon: <Building2 className="w-4 h-4" /> },
    { label: "Agency Staff", href: "/agency/staff", icon: <Users className="w-4 h-4" /> },
    { label: "Agency Setup", href: "/agency/onboarding", icon: <CheckCircle2 className="w-4 h-4" /> },
    { label: "Marketplace" },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "Privacy Policy", href: "/privacy", icon: <Lock className="w-4 h-4" /> },
  ],
  STAFF: [
    { label: "Delegated Operations" },
    { label: "Redaction Queue", href: "/staff", icon: <FileWarning className="w-4 h-4" /> },
    { label: "Verification Queue", href: "/admin/verification", icon: <UserCheck className="w-4 h-4" /> },
    { label: "Lead Pipeline", href: "/admin/leads", icon: <Layers className="w-4 h-4" /> },
    { label: "Feedback", href: "/admin/feedback", icon: <CheckCircle2 className="w-4 h-4" /> },
    { label: "Agency Portal", href: "/agency", icon: <Building2 className="w-4 h-4" /> },
    { label: "Public Site" },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
  ],
  MAIN_ADMIN: [
    { label: "Overview" },
    { label: "KPI Dashboard", href: "/admin", icon: <LayoutDashboard className="w-4 h-4" /> },
    { label: "Lead Pipeline", href: "/admin/leads", icon: <Layers className="w-4 h-4" /> },
    { label: "Verification Queue", href: "/admin/verification", icon: <UserCheck className="w-4 h-4" /> },
    { label: "Redaction Queue", href: "/staff", icon: <FileWarning className="w-4 h-4" /> },
    { label: "Governance" },
    { label: "Subjects & Locations", href: "/admin/governance", icon: <Globe className="w-4 h-4" /> },
    { label: "Trust, Safety & Audit", href: "/admin/trust-safety", icon: <ShieldAlert className="w-4 h-4" /> },
    { label: "Feedback", href: "/admin/feedback", icon: <CheckCircle2 className="w-4 h-4" /> },
    { label: "Platform Settings", href: "/admin/settings", icon: <UserCog className="w-4 h-4" /> },
    { label: "Public Site" },
    { label: "Public Home", href: "/", icon: <Home className="w-4 h-4" /> },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "Sign In Flow", href: "/auth", icon: <Smartphone className="w-4 h-4" /> },
  ],
};

const ALL_ROLES: UserRole[] = [
  "MAIN_ADMIN",
  "STAFF",
  "AGENCY_ADMIN",
  "TUTOR",
  "STUDENT",
  "PUBLIC",
];

const WORKSPACE_PREFIXES = ["/admin", "/staff", "/agency", "/tutor", "/student"];

function isWorkspaceRoute(pathname: string): boolean {
  return WORKSPACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

const PUBLIC_LINKS = [
  { label: "Find Tutors", href: "/search" },
  { label: "Become a Tutor", href: "/auth?purpose=REGISTRATION&next=/tutor/wizard" },
  { label: "How It Works", href: "/#how-it-works" },
  { label: "About", href: "/about" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { role, setRole, userName, staffPermissions, signOut, notifications, markAllRead } = useRole();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const roleMenuRef = useRef<HTMLDivElement>(null);
  const notifMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!roleOpen && !notifOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (roleOpen && roleMenuRef.current && !roleMenuRef.current.contains(target)) {
        setRoleOpen(false);
      }
      if (notifOpen && notifMenuRef.current && !notifMenuRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [roleOpen, notifOpen]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("gk_theme");
      if (saved === "dark") {
        setTheme("dark");
        document.documentElement.setAttribute("data-theme", "dark");
      }
    } catch {
      // ignore
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setRoleOpen(false);
        setNotifOpen(false);
        setSidebarOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("gk_theme", next);
    } catch {
      // ignore
    }
  };

  const unread = notifications.filter((n) => !n.is_read).length;
  const meta = ROLE_META[role];
  const showRoleSwitcher = isPreviewModeEnabled();
  const inWorkspace = isWorkspaceRoute(pathname);

  const navItems = useMemo(() => {
    const base = ROLE_NAV[role];
    if (role !== "STAFF" || showRoleSwitcher) return base;
    const isAgencyStaff = staffPermissions.some((p) => p.startsWith("AGENCY:"));
    const has = (key: string) => staffPermissions.includes(key);
    return base.filter((item, idx) => {
      if (!item.href) {
        // Hide orphaned section headers when no following nav link survives permission filtering
        const nextItem = base[idx + 1];
        if (!nextItem || !nextItem.href) return false;
        return base
          .slice(idx + 1)
          .find((candidate) => !candidate.href) !== nextItem;
      }
      if (item.href === "/agency") return isAgencyStaff;
      if (item.href === "/staff" || item.href === "/admin/verification") {
        return !isAgencyStaff && has("DOC_VERIFICATION");
      }
      if (item.href === "/admin/leads") {
        return !isAgencyStaff && (has("STUDENT_LEADS") || has("TUTOR_LEADS"));
      }
      if (item.href === "/admin/feedback") {
        return !isAgencyStaff && has("FEEDBACK_MGMT");
      }
      return true;
    });
  }, [role, staffPermissions, showRoleSwitcher]);

  const handleSelectRole = (nextRole: UserRole) => {
    setRole(nextRole);
    setRoleOpen(false);
    router.push(ROLE_META[nextRole].homePath);
  };

  const handleSignOut = async () => {
    await signOut();
    setSidebarOpen(false);
    router.push("/auth");
  };

  const displayName = showRoleSwitcher ? meta.userName : userName || meta.label;
  const displayInitials = showRoleSwitcher
    ? meta.initials
    : (userName || meta.label)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? "")
        .join("") || "U";

  // Public consumer shell (clean top bar + generous full-width canvas + dark 3-col footer)
  if (!inWorkspace) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--surface)]">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-[var(--brand-solid)] focus:text-white focus:text-xs focus:font-semibold"
        >
          Skip to main content
        </a>

        <header className="sticky top-0 h-[64px] bg-[var(--white)]/95 backdrop-blur border-b border-[var(--border)] z-40 no-print">
          <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <Image
                src="/logo.png"
                alt="GuruKhojo"
                width={38}
                height={28}
                className="h-8 w-auto object-contain"
                priority
              />
              <div className="flex flex-col leading-tight">
                <span className="text-[16px] font-bold tracking-tight text-[var(--dark)]">
                  Guru<span className="text-[var(--brand)]">Khojo</span>
                </span>
                <span className="text-xs font-medium text-[var(--mid)]">
                  Nagpur &amp; Amravati
                </span>
              </div>
            </Link>

            {/* Center desktop links */}
            <nav className="hidden lg:flex items-center gap-5" aria-label="Primary navigation">
              {PUBLIC_LINKS.map((link) => {
                const active =
                  link.href === "/search"
                    ? pathname === "/search" || pathname.startsWith("/tutors/")
                    : pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={`px-2.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? "text-[var(--brand)] bg-[var(--brand-pale)] font-semibold"
                        : "text-[var(--dark3)] hover:text-[var(--brand)] hover:bg-[var(--surface)]"
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>

            {/* Right controls */}
            <div className="flex items-center gap-2">
              {showRoleSwitcher && (
                <div ref={roleMenuRef} className="relative hidden sm:block">
                  <button
                    type="button"
                    aria-expanded={roleOpen}
                    aria-haspopup="menu"
                    onClick={() => setRoleOpen((v) => !v)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--dark3)] cursor-pointer"
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
                    <span>{meta.label}</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                  {roleOpen && (
                    <div role="menu" className="absolute right-0 mt-2 w-52 rounded-xl bg-[var(--white)] border border-[var(--border)] shadow-xl overflow-hidden z-50">
                      <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--mid)] bg-[var(--surface)] border-b border-[var(--border)]">
                        Switch Role Preview
                      </div>
                      {ALL_ROLES.map((r) => (
                        <button
                          key={r}
                          role="menuitem"
                          type="button"
                          onClick={() => handleSelectRole(r)}
                          className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--surface2)] cursor-pointer"
                        >
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ROLE_META[r].color }} />
                          <span>{ROLE_META[r].label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={toggleTheme}
                className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-[var(--surface2)] text-[var(--dark3)] cursor-pointer"
                aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              >
                {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>

              <Link
                href={role === "PUBLIC" ? "/auth" : meta.homePath}
                className="px-3.5 sm:px-4 py-1.5 rounded-full border border-[var(--brand)]/40 text-[var(--brand)] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 hover:bg-[var(--brand-pale)] transition-colors"
              >
                {role === "PUBLIC" ? "Sign In" : meta.label}
              </Link>

              <button
                type="button"
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-[var(--surface2)] text-[var(--dark3)] shrink-0"
                aria-label="Toggle menu"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Mobile dropdown nav */}
          {mobileMenuOpen && (
            <nav
              aria-label="Mobile navigation"
              className="lg:hidden bg-[var(--white)] border-b border-[var(--border)] px-4 py-3 space-y-1 shadow-lg"
            >
              {PUBLIC_LINKS.map((link) => {
                const active =
                  link.href === "/search"
                    ? pathname === "/search" || pathname.startsWith("/tutors/")
                    : pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`block px-3 py-3 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? "bg-[var(--brand-light)] text-[var(--brand)] font-semibold"
                        : "text-[var(--dark3)] hover:bg-[var(--brand-pale)] hover:text-[var(--brand)]"
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>
          )}
        </header>

        <main id="main-content" className="flex-1 w-full">
          <div className={pathname === "/" ? "w-full" : "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8"}>
            {children}
          </div>
        </main>

        {/* Clean dark 3-column consumer footer */}
        <footer className="bg-[#1c1917] text-[#e7e0d8] mt-16 no-print">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <Image
                    src="/logo.png"
                    alt="GuruKhojo"
                    width={32}
                    height={24}
                    className="h-7 w-auto object-contain rounded bg-white p-0.5"
                  />
                  <span className="text-base font-bold text-white">GuruKhojo</span>
                </div>
                <p className="text-xs text-[#a8a29e] leading-relaxed max-w-xs">
                  Privacy-first local tutor discovery for Nagpur and Amravati. Browse without logging in; contact details are shared only after tutor acceptance.
                </p>
                {(process.env.NEXT_PUBLIC_CONTACT_EMAIL || process.env.NEXT_PUBLIC_CONTACT_PHONE) && (
                  <div className="space-y-1 text-xs text-[#e7e0d8]">
                    {process.env.NEXT_PUBLIC_CONTACT_EMAIL && (
                      <div>
                        <a
                          href={`mailto:${process.env.NEXT_PUBLIC_CONTACT_EMAIL}`}
                          className="hover:underline text-[#f5f2ee]"
                        >
                          {process.env.NEXT_PUBLIC_CONTACT_EMAIL}
                        </a>
                      </div>
                    )}
                    {process.env.NEXT_PUBLIC_CONTACT_PHONE && (
                      <div>
                        <a
                          href={`tel:${process.env.NEXT_PUBLIC_CONTACT_PHONE.replace(/[^\d+]/g, "")}`}
                          className="hover:underline text-[#f5f2ee]"
                        >
                          {process.env.NEXT_PUBLIC_CONTACT_PHONE}
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="font-bold text-white tracking-wide">Students</div>
                <ul className="space-y-2 text-[#a8a29e]">
                  <li><Link href="/search" className="hover:text-white transition-colors">Find Tutors</Link></li>
                  <li><Link href="/#how-it-works" className="hover:text-white transition-colors">How It Works</Link></li>
                  <li><Link href="/#faq" className="hover:text-white transition-colors">FAQ</Link></li>
                </ul>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="font-bold text-white tracking-wide">Tutors</div>
                <ul className="space-y-2 text-[#a8a29e]">
                  <li><Link href="/auth?purpose=REGISTRATION&next=/tutor/wizard" className="hover:text-white transition-colors">Register as Tutor</Link></li>
                  <li><Link href="/#how-it-works" className="hover:text-white transition-colors">Verification Review</Link></li>
                  <li><Link href="/auth" className="hover:text-white transition-colors">Tutor Sign In</Link></li>
                </ul>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="font-bold text-white tracking-wide">Trust &amp; Legal</div>
                <ul className="space-y-2 text-[#a8a29e]">
                  <li><Link href="/about" className="hover:text-white transition-colors">About GuruKhojo</Link></li>
                  <li><Link href="/privacy" className="hover:text-white transition-colors">Privacy Policy</Link></li>
                  <li><Link href="/terms" className="hover:text-white transition-colors">Terms of Use</Link></li>
                  <li><Link href="/disclaimer" className="hover:text-white transition-colors">Disclaimer</Link></li>
                  <li><Link href="/acceptable-use" className="hover:text-white transition-colors">Acceptable Use</Link></li>
                  <li><Link href="/intellectual-property" className="hover:text-white transition-colors">IP &amp; Brand Notice</Link></li>
                  <li><Link href="/data-rights" className="hover:text-white transition-colors">Data Rights</Link></li>
                  <li><Link href="/contact" className="hover:text-white transition-colors">Contact &amp; Grievance</Link></li>
                  <li>
                    <a
                      href="https://github.com/dhirajnavghare/gurukhojo.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-white transition-colors"
                    >
                      Source Code (AGPL-3.0)
                    </a>
                  </li>
                </ul>
              </div>
            </div>

            <div className="mt-10 pt-6 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#a8a29e]">
              <span>© 2026 GuruKhojo · Serving Nagpur &amp; Amravati, Maharashtra, India</span>
              <span>
                Independent individual-operated platform · &ldquo;Verified Tutor&rdquo; indicates platform onboarding review, not a government background check.
              </span>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  // Authenticated workspace shell (retains full sidebar dashboard)
  return (
    <div className="min-h-screen flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-[var(--brand-solid)] focus:text-white focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      <header className="fixed top-0 inset-x-0 h-[60px] bg-[var(--white)] border-b border-[var(--border)] z-40 flex items-center px-2.5 sm:px-4 gap-1.5 sm:gap-3 shadow-xs no-print">
        <button
          type="button"
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen((v) => !v)}
          className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-[var(--surface2)] text-[var(--dark3)]"
          aria-label="Toggle navigation"
        >
          {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>

        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <Image
            src="/logo.png"
            alt="GuruKhojo"
            width={40}
            height={28}
            className="h-8 w-auto object-contain"
            priority
          />
          <div className="hidden sm:flex flex-col leading-tight">
            <span className="text-[16px] font-bold tracking-tight text-[var(--dark)]">
              Guru<span className="text-[var(--brand)]">Khojo</span>
            </span>
            <span className="text-[10px] font-medium text-[var(--mid)] uppercase tracking-wider">
              Workspace
            </span>
          </div>
        </Link>

        <div className="flex-1" />

        <Link
          href="/search"
          className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[var(--brand-pale)] text-[var(--brand)] border border-[var(--brand)]/20 hover:bg-[var(--brand-light)] transition-colors"
        >
          <Search className="w-3.5 h-3.5" />
          Find Tutors
        </Link>

        {showRoleSwitcher ? (
          <div ref={roleMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={roleOpen}
              onClick={() => {
                setRoleOpen((v) => !v);
                setNotifOpen(false);
              }}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--brand)] text-xs font-semibold text-[var(--dark3)] transition-colors cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
              <span>{meta.label}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--muted)]" />
            </button>
            {roleOpen && (
              <div className="absolute right-0 mt-2 w-56 rounded-xl bg-[var(--white)] border border-[var(--border)] shadow-xl overflow-hidden z-50">
                <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--mid)] bg-[var(--surface)] border-b border-[var(--border)]">
                  Switch Role Preview
                </div>
                {ALL_ROLES.map((r) => {
                  const rm = ROLE_META[r];
                  const active = r === role;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => handleSelectRole(r)}
                      className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--brand-pale)] text-[var(--brand)] font-semibold"
                          : "text-[var(--dark3)] hover:bg-[var(--surface2)]"
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: rm.color }} />
                      <span className="flex-1">{rm.label}</span>
                      {active && <span className="text-[10px]">Active</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : role === "PUBLIC" ? (
          <Link
            href="/auth"
            title="Sign In"
            className="px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--brand)] text-xs font-semibold text-[var(--dark3)] transition-colors"
          >
            Sign In
          </Link>
        ) : (
          <div className="flex items-center gap-1.5">
            <span
              title={displayName}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--dark3)]"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
              {meta.label}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              title="Sign Out"
              aria-label="Sign out"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--white)] hover:border-[var(--brand)] hover:text-[var(--brand)] text-xs font-semibold text-[var(--dark3)] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={toggleTheme}
          className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--surface2)] text-[var(--dark3)] cursor-pointer"
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
        >
          {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        {(showRoleSwitcher || role !== "PUBLIC") && (
          <div ref={notifMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={notifOpen}
              onClick={() => {
                setNotifOpen((v) => !v);
                setRoleOpen(false);
              }}
              className="relative w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--surface2)] text-[var(--dark3)] cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unread > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--brand-solid)] text-white text-[10px] font-bold flex items-center justify-center">
                  {unread}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl bg-[var(--white)] border border-[var(--border)] shadow-xl overflow-hidden z-50">
                <div className="px-4 py-2.5 flex items-center justify-between bg-[var(--surface)] border-b border-[var(--border)]">
                  <span className="text-xs font-bold text-[var(--dark)]">Notifications</span>
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-[11px] font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="divide-y divide-[var(--border)] max-h-72 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-4 text-xs text-[var(--mid)] text-center">No notifications yet.</div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`px-4 py-3 text-xs ${n.is_read ? "bg-[var(--white)]" : "bg-[var(--brand-pale)]"}`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className="font-semibold text-[var(--dark)]">{n.title}</span>
                          <span className="text-[10px] text-[var(--mid)]">{n.created_at}</span>
                        </div>
                        <p className="text-[var(--dark3)] leading-relaxed">{n.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {(showRoleSwitcher || role !== "PUBLIC") && (
          <div
            className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
            style={{ backgroundColor: meta.color }}
            title={displayName}
          >
            {displayInitials}
          </div>
        )}
      </header>

      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/35 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed top-[60px] left-0 bottom-0 w-[248px] bg-[var(--white)] border-r border-[var(--border)] z-30 overflow-y-auto transition-transform duration-200 no-print ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <nav aria-label="Workspace navigation" className="p-3 space-y-0.5">
          {navItems.map((item, idx) => {
            if (!item.href) {
              return (
                <div
                  key={`${item.label}-${idx}`}
                  className="px-3 pt-4 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]"
                >
                  {item.label}
                </div>
              );
            }
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? "bg-[var(--brand-light)] text-[var(--brand)] font-semibold"
                    : "text-[var(--dark3)] hover:bg-[var(--surface2)]"
                }`}
              >
                <span className={active ? "text-[var(--brand)]" : "text-[var(--mid)]"}>{item.icon}</span>
                <span className="flex-1 truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3.5 mt-4 mx-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--mid)] space-y-1.5">
          <div className="font-semibold text-[var(--dark)]">Need help?</div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <Link href="/contact" className="text-[var(--brand)] hover:underline font-medium">
              Support
            </Link>
            <Link href="/privacy" className="hover:text-[var(--dark)] hover:underline">
              Privacy
            </Link>
            <Link href="/data-rights" className="hover:text-[var(--dark)] hover:underline">
              Data Rights
            </Link>
            <a
              href="https://github.com/dhirajnavghare/gurukhojo.com"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--dark)] hover:underline"
            >
              Source
            </a>
          </div>
          <div className="text-[11px]">Maharashtra, India · No ad cookies</div>
        </div>
      </aside>

      <main id="main-content" className="pt-[60px] lg:pl-[248px] flex-1 flex flex-col">
        <div
          className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 flex-1"
          onClick={() => {
            if (roleOpen) setRoleOpen(false);
            if (notifOpen) setNotifOpen(false);
          }}
        >
          {children}
        </div>
      </main>
    </div>
  );
}
