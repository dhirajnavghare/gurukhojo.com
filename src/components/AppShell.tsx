"use client";

import React, { useEffect, useState } from "react";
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
import type { UserRole } from "@/lib/types";

interface NavItem {
  label: string;
  href?: string;
  icon?: React.ReactNode;
  badge?: string;
}

const ROLE_NAV: Record<UserRole, NavItem[]> = {
  PUBLIC: [
    { label: "Public Marketplace" },
    { label: "Home", href: "/", icon: <Home className="w-4 h-4" /> },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "Verify Mobile (OTP)", href: "/auth", icon: <Smartphone className="w-4 h-4" /> },
    { label: "Privacy & Trust" },
    { label: "Privacy Notice", href: "/privacy", icon: <Lock className="w-4 h-4" /> },
    { label: "Terms of Use", href: "/terms", icon: <ShieldCheck className="w-4 h-4" /> },
    { label: "Data & Privacy Rights", href: "/data-rights", icon: <ShieldCheck className="w-4 h-4" /> },
    { label: "Contact & Grievance", href: "/contact", icon: <ShieldAlert className="w-4 h-4" /> },
  ],
  STUDENT: [
    { label: "Student Portal" },
    { label: "Home", href: "/", icon: <Home className="w-4 h-4" /> },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "My Requirements", href: "/student", icon: <Layers className="w-4 h-4" /> },
    { label: "OTP Session", href: "/auth", icon: <Smartphone className="w-4 h-4" /> },
    { label: "Privacy & Rights" },
    { label: "Data & Privacy", href: "/data-rights", icon: <ShieldCheck className="w-4 h-4" /> },
    { label: "Privacy Notice", href: "/privacy", icon: <Lock className="w-4 h-4" /> },
  ],
  TUTOR: [
    { label: "Tutor Workspace" },
    { label: "My Dashboard", href: "/tutor", icon: <LayoutDashboard className="w-4 h-4" />, badge: "1" },
    { label: "4-Step Wizard", href: "/tutor/wizard", icon: <UserCheck className="w-4 h-4" /> },
    { label: "Edit Profile", href: "/tutor/profile", icon: <UserCog className="w-4 h-4" /> },
    { label: "Busy Schedule", href: "/tutor/schedule", icon: <CalendarClock className="w-4 h-4" /> },
    { label: "Marketplace" },
    { label: "Public Search", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "Data & Privacy", href: "/data-rights", icon: <ShieldCheck className="w-4 h-4" /> },
  ],
  AGENCY_ADMIN: [
    { label: "Agency Portal" },
    { label: "Overview & Roster", href: "/agency", icon: <Building2 className="w-4 h-4" /> },
    { label: "Agency Staff", href: "/agency/staff", icon: <Users className="w-4 h-4" />, badge: "8/10" },
    { label: "Agency Setup", href: "/agency/onboarding", icon: <CheckCircle2 className="w-4 h-4" /> },
    { label: "Marketplace" },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "Privacy Notice", href: "/privacy", icon: <Lock className="w-4 h-4" /> },
  ],
  STAFF: [
    { label: "Delegated Operations" },
    { label: "Redaction Queue", href: "/staff", icon: <FileWarning className="w-4 h-4" />, badge: "2" },
    { label: "Verification Queue", href: "/admin/verification", icon: <UserCheck className="w-4 h-4" />, badge: "3" },
    { label: "Complaints & Trust", href: "/admin/trust-safety", icon: <ShieldAlert className="w-4 h-4" /> },
    { label: "Public Site" },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
  ],
  MAIN_ADMIN: [
    { label: "Overview" },
    { label: "KPI Dashboard", href: "/admin", icon: <LayoutDashboard className="w-4 h-4" /> },
    { label: "Lead Pipeline", href: "/admin/leads", icon: <Layers className="w-4 h-4" />, badge: "6" },
    { label: "Verification Queue", href: "/admin/verification", icon: <UserCheck className="w-4 h-4" />, badge: "3" },
    { label: "Redaction Queue", href: "/staff", icon: <FileWarning className="w-4 h-4" />, badge: "2" },
    { label: "Governance" },
    { label: "Subjects & Locations", href: "/admin/governance", icon: <Globe className="w-4 h-4" /> },
    { label: "Trust, Safety & Audit", href: "/admin/trust-safety", icon: <ShieldAlert className="w-4 h-4" /> },
    { label: "Feedback", href: "/admin/feedback", icon: <CheckCircle2 className="w-4 h-4" /> },
    { label: "Platform Settings", href: "/admin/settings", icon: <UserCog className="w-4 h-4" /> },
    { label: "Switch Preview" },
    { label: "Public Home", href: "/", icon: <Home className="w-4 h-4" /> },
    { label: "Find Tutors", href: "/search", icon: <Search className="w-4 h-4" /> },
    { label: "OTP Auth Flow", href: "/auth", icon: <Smartphone className="w-4 h-4" /> },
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

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { role, setRole, notifications, markAllRead } = useRole();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");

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
  const navItems = ROLE_NAV[role];

  const showRoleSwitcher = process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK !== "false";

  const handleSelectRole = (nextRole: UserRole) => {
    setRole(nextRole);
    setRoleOpen(false);
    router.push(ROLE_META[nextRole].homePath);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-[var(--brand)] focus:text-white focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>
      {/* Top Navbar */}
      <header className="fixed top-0 inset-x-0 h-[60px] bg-[var(--white)] border-b border-[var(--border)] z-40 flex items-center px-2.5 sm:px-4 gap-1.5 sm:gap-3 shadow-xs no-print">
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          className="lg:hidden p-2 rounded-lg hover:bg-[var(--surface2)] text-[var(--dark3)]"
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
              Tutor Discovery · India
            </span>
          </div>
        </Link>

        <div className="flex-1" />

        {/* Quick Search Link */}
        <Link
          href="/search"
          className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[var(--brand-pale)] text-[var(--brand)] border border-[var(--brand)]/20 hover:bg-[var(--brand-light)] transition-colors"
        >
          <Search className="w-3.5 h-3.5" />
          Public Tutor Search
        </Link>

        {/* Role Switcher (preview/dev mode only) */}
        {showRoleSwitcher ? (
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setRoleOpen((v) => !v);
              setNotifOpen(false);
            }}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--brand)] text-xs font-semibold text-[var(--dark3)] transition-colors cursor-pointer"
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: meta.color }}
            />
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
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: rm.color }}
                    />
                    <span className="flex-1">{rm.label}</span>
                    {active && <span className="text-[10px]">Active</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        ) : (
          <Link
            href="/auth"
            className="px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--brand)] text-xs font-semibold text-[var(--dark3)] transition-colors"
          >
            {role === "PUBLIC" ? "Sign In" : meta.label}
          </Link>
        )}

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--surface2)] text-[var(--dark3)] cursor-pointer"
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
          title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
        >
          {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        {/* Notifications (shown only when signed in or in preview mode) */}
        {(showRoleSwitcher || role !== "PUBLIC") && (
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((v) => !v);
                setRoleOpen(false);
              }}
              className="relative w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--surface2)] text-[var(--dark3)] cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unread > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--brand)] text-white text-[10px] font-bold flex items-center justify-center">
                  {unread}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl bg-[var(--white)] border border-[var(--border)] shadow-xl overflow-hidden z-50">
                <div className="px-4 py-2.5 flex items-center justify-between bg-[var(--surface)] border-b border-[var(--border)]">
                  <span className="text-xs font-bold text-[var(--dark)]">
                    Notifications
                  </span>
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
                    <div className="px-4 py-4 text-xs text-[var(--mid)] text-center">
                      No notifications yet.
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`px-4 py-3 text-xs ${
                          n.is_read ? "bg-[var(--white)]" : "bg-[var(--brand-pale)]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className="font-semibold text-[var(--dark)]">
                            {n.title}
                          </span>
                          <span className="text-[10px] text-[var(--mid)]">
                            {n.created_at}
                          </span>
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

        {/* Avatar (shown only when signed in or in preview mode) */}
        {(showRoleSwitcher || role !== "PUBLIC") && (
          <div
            className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
            style={{ backgroundColor: meta.color }}
            title={meta.userName}
          >
            {meta.initials}
          </div>
        )}
      </header>

      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/35 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed top-[60px] left-0 bottom-0 w-[248px] bg-[var(--white)] border-r border-[var(--border)] z-30 overflow-y-auto transition-transform duration-200 no-print ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <nav className="p-3 space-y-0.5">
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
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                  active
                    ? "bg-[var(--brand-light)] text-[var(--brand)] font-semibold"
                    : "text-[var(--dark3)] hover:bg-[var(--surface2)]"
                }`}
              >
                <span className={active ? "text-[var(--brand)]" : "text-[var(--mid)]"}>
                  {item.icon}
                </span>
                <span className="flex-1 truncate">{item.label}</span>
                {item.badge && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--brand-pale)] text-[var(--brand)] border border-[var(--brand)]/20">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 mt-4 mx-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--mid)] space-y-1">
          <div className="font-semibold text-[var(--dark)]">
            Independent Platform
          </div>
          <div>Maharashtra, India</div>
          <div>No tracking or ad cookies</div>
        </div>
      </aside>

      {/* Main Content */}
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

        {/* Global Legal & Unregistered Brand Footer */}
        <footer className="border-t border-[var(--border)] bg-white/80 mt-8 px-4 sm:px-6 lg:px-8 py-5 text-[11px] text-[var(--mid)] no-print">
          <div className="max-w-7xl mx-auto space-y-2.5">
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 font-medium text-[var(--dark3)]">
              <Link href="/privacy" className="hover:text-[var(--brand)]">Privacy Policy</Link>
              <Link href="/terms" className="hover:text-[var(--brand)]">Terms of Use</Link>
              <Link href="/disclaimer" className="hover:text-[var(--brand)]">Disclaimer</Link>
              <Link href="/acceptable-use" className="hover:text-[var(--brand)]">Acceptable Use</Link>
              <Link href="/intellectual-property" className="hover:text-[var(--brand)]">IP &amp; Brand Notice</Link>
              <Link href="/data-rights" className="hover:text-[var(--brand)]">Data Rights</Link>
              <Link href="/contact" className="hover:text-[var(--brand)]">Contact &amp; Grievance</Link>
            </div>
            <p className="leading-relaxed text-[var(--mid)]">
              GuruKhojo (gurukhojo.com) is an independent, unregistered individual-operated discovery platform in Maharashtra, India. It is not a Pvt. Ltd. company, LLP, partnership, or registered trademark (®). When running without a live database, sample profiles and figures are for preview only. No online payments are processed on this site.
            </p>
          </div>
        </footer>
      </main>
    </div>
  );
}
