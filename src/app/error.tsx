"use client";

import React from "react";
import Link from "next/link";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="max-w-lg mx-auto my-12 gk-card p-8 text-center space-y-3">
      <h1 className="text-2xl font-extrabold text-[var(--red)]">Something went wrong</h1>
      <p className="text-sm text-[var(--mid)] leading-relaxed">
        An unexpected error occurred. Internal details are hidden for your security. Please try again or return home.
      </p>
      <div className="flex flex-wrap justify-center gap-2 pt-2">
        <button type="button" onClick={reset} className="gk-btn-primary">
          Try Again
        </button>
        <Link href="/" className="gk-btn-outline">
          Go Home
        </Link>
      </div>
    </div>
  );
}
