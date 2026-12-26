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
    document.documentElement.style.setProperty(
      "--gk-toast-bottom",
      visible ? "6.25rem" : "1.25rem"
    );
    return () => {
      document.documentElement.style.removeProperty("--gk-toast-bottom");
    };
  }, [visible]);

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

  return (
    <div
      role="region"
      aria-label="Cookie and storage notice"
      className={`fixed bottom-4 left-4 right-4 ${
        hasSidebar ? "lg:left-[264px]" : ""
      } z-40 max-w-2xl rounded-xl bg-[#1C1917] text-white p-3.5 shadow-xl border border-white/10 flex flex-wrap sm:flex-nowrap items-center gap-3 text-xs no-print`}
    >
      <Cookie className="w-4 h-4 text-[#FDA47E] shrink-0" />
      <p className="flex-1 leading-relaxed text-white/90">
        We use only essential session storage/cookies (<code>gk_jwt</code>) for sign-in security —{" "}
        <strong>no advertising or third-party tracking cookies</strong>. See our{" "}
        <Link href="/privacy" className="underline font-semibold text-[#FDA47E]">
          Privacy Policy
        </Link>
        .
      </p>
      <button
        type="button"
        onClick={dismiss}
        className="px-3 py-1.5 rounded-lg bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white font-semibold shrink-0 cursor-pointer"
      >
        Got it
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss storage notice"
        className="text-white/60 hover:text-white cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
