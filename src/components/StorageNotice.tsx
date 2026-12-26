"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cookie, X } from "lucide-react";

const STORAGE_KEY = "gk_storage_notice_ack_v1";
const WORKSPACE_PREFIXES = ["/student", "/tutor", "/agency", "/staff", "/admin"];

export function StorageNotice() {
  const pathname = usePathname() || "";
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(STORAGE_KEY)) setVisible(true);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onTutor = pathname.startsWith("/tutors/");
    document.documentElement.style.setProperty(
      "--gk-toast-bottom",
      visible ? (onTutor ? "8.5rem" : "4.25rem") : onTutor ? "5rem" : "1.25rem"
    );
    return () => {
      document.documentElement.style.removeProperty("--gk-toast-bottom");
    };
  }, [visible, pathname]);

  if (!visible) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // ignore
    }
    setVisible(false);
  };

  const hasSidebar = WORKSPACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const onTutorDetail = pathname.startsWith("/tutors/");

  return (
    <div
      role="region"
      aria-label="Cookie and storage notice"
      className={`fixed ${
        onTutorDetail ? "bottom-[68px] sm:bottom-0" : "bottom-0"
      } inset-x-0 ${
        hasSidebar ? "lg:left-[248px]" : ""
      } z-40 bg-[#1C1917]/95 backdrop-blur border-t border-white/10 text-white px-4 py-2 text-[11px] sm:text-xs no-print`}
    >
      <div className="max-w-7xl mx-auto flex items-center gap-2.5">
        <Cookie className="w-3.5 h-3.5 text-[#FDA47E] shrink-0 hidden sm:block" />
        <p className="flex-1 leading-snug text-white/90 min-w-0">
          Essential session storage/cookies (<code>gk_jwt</code>) only —{" "}
          <strong>no ads or tracking cookies</strong>.{" "}
          <Link href="/privacy" className="underline font-semibold text-[#FDA47E] whitespace-nowrap">
            Privacy Policy
          </Link>
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="px-3 py-1 rounded-md bg-[var(--brand-solid)] hover:bg-[var(--brand-hover)] text-white font-semibold shrink-0 cursor-pointer whitespace-nowrap"
        >
          Got it
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss storage notice"
          className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded text-white/75 hover:text-white shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
