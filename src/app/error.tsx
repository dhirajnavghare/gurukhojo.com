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
      <div className="text-3xl font-extrabold text-[var(--red)]">Something went wrong</div>
      <p className="text-xs text-[var(--mid)]">
        An unexpected error occurred. Internal details are hidden for security. Please try again.
      </p>
      <div className="flex justify-center gap-2 pt-2">
        <button type="button" onClick={reset} className="gk-btn-primary text-xs">
          Try Again
        </button>
        <Link href="/" className="gk-btn-outline text-xs">
          Go Home
        </Link>
      </div>
    </div>
  );
}
