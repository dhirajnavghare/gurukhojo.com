"use client";

import React from "react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en-IN">
      <body style={{ fontFamily: "sans-serif", background: "#f5f0eb", color: "#1c1917", padding: "3rem" }}>
        <div style={{ maxWidth: 440, margin: "0 auto", background: "#fff", borderRadius: 12, padding: 32, textAlign: "center", border: "1px solid #e7e0d8" }}>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Unexpected Application Error</h1>
          <p style={{ fontSize: 13, color: "#78716c", marginBottom: 20 }}>
            Please refresh or try again. No internal error details are exposed.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={reset}
              style={{ background: "#b84400", color: "#fff", border: "none", borderRadius: 8, padding: "10px 18px", fontWeight: 600, cursor: "pointer" }}
            >
              Reload
            </button>
            <a
              href="/"
              style={{ background: "transparent", color: "#1c1917", border: "1px solid #e7e0d8", borderRadius: 8, padding: "10px 18px", fontWeight: 600, textDecoration: "none" }}
            >
              Go Home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
