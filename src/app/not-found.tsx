import React from "react";
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="max-w-lg mx-auto my-12 gk-card p-8 text-center space-y-3">
      <div className="text-5xl font-extrabold text-[var(--brand)]">404</div>
      <h1 className="text-xl font-bold text-[var(--dark)]">Page Not Found</h1>
      <p className="text-xs text-[var(--mid)]">
        The page you are looking for does not exist or may have moved.
      </p>
      <div className="flex justify-center gap-2 pt-2">
        <Link href="/" className="gk-btn-primary text-xs">
          Go Home
        </Link>
        <Link href="/search" className="gk-btn-outline text-xs">
          Find Tutors
        </Link>
      </div>
    </div>
  );
}
