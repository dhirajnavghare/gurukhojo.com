"use client";

import React, { useEffect, useRef, useState } from "react";
import { Eraser, ShieldCheck } from "lucide-react";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function RedactionCanvas({
  docName,
  tutorName,
  last4,
  onSubmit,
}: {
  docName: string;
  tutorName: string;
  last4: string;
  onSubmit: (boxCount: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const W = 480;
  const H = 260;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#FAF7F2";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#E7E0D8";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);

    // Header strip
    ctx.fillStyle = "#B84400";
    ctx.fillRect(0, 0, W, 38);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("STAGING PREVIEW · MANUAL REDACTION REVIEW", 18, 24);

    // Placeholder document fields (never raw Aadhaar digits!)
    ctx.fillStyle = "#1C1917";
    ctx.font = "bold 14px sans-serif";
    ctx.fillText(`Document: ${docName}`, 24, 72);
    ctx.font = "13px sans-serif";
    ctx.fillStyle = "#44403C";
    ctx.fillText(`Applicant: ${tutorName}`, 24, 98);
    ctx.fillText("Region to verify & redact:", 24, 128);

    // Masked placeholder representation — zero raw Aadhaar stored/rendered
    ctx.fillStyle = "#EFEAE2";
    ctx.fillRect(24, 140, 270, 34);
    ctx.fillStyle = "#44403C";
    ctx.font = "bold 14px monospace";
    ctx.fillText(`ID: [UNMASKED REGION]  ${last4}`, 34, 162);

    ctx.fillStyle = "#78716C";
    ctx.font = "11px sans-serif";
    ctx.fillText(
      "Drag a box to record review completion before promoting to private storage.",
      24,
      202
    );
    ctx.fillText("ID redaction policy · Never store or log raw ID digits", 24, 224);

    // Watermark
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = "#B84400";
    ctx.font = "bold 30px sans-serif";
    ctx.translate(W / 2, H / 2 + 12);
    ctx.rotate(-0.28);
    ctx.textAlign = "center";
    ctx.fillText("MANUAL REDACTION", 0, 0);
    ctx.restore();

    // Committed boxes
    boxes.forEach((b) => {
      ctx.fillStyle = "rgba(28,25,23,0.92)";
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("REDACTED", b.x + b.w / 2, b.y + b.h / 2 + 3);
    });

    if (draft) {
      ctx.fillStyle = "rgba(28,25,23,0.5)";
      ctx.fillRect(draft.x, draft.y, draft.w, draft.h);
      ctx.strokeStyle = "#B84400";
      ctx.lineWidth = 2;
      ctx.strokeRect(draft.x, draft.y, draft.w, draft.h);
    }
  }, [boxes, draft, docName, tutorName, last4]);

  const toCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * W) / rect.width,
      y: ((e.clientY - rect.top) * H) / rect.height,
    };
  };

  return (
    <div className="space-y-3">
      <div className="rounded-lg overflow-hidden border border-[var(--border)] bg-white">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          className="w-full h-auto cursor-crosshair touch-none block"
          onPointerDown={(e) => {
            const p = toCoords(e);
            startRef.current = p;
            setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
          }}
          onPointerMove={(e) => {
            if (!startRef.current) return;
            const p = toCoords(e);
            setDraft({
              x: Math.min(startRef.current.x, p.x),
              y: Math.min(startRef.current.y, p.y),
              w: Math.abs(p.x - startRef.current.x),
              h: Math.abs(p.y - startRef.current.y),
            });
          }}
          onPointerUp={() => {
            if (draft && draft.w > 10 && draft.h > 8) {
              setBoxes((prev) => [...prev, draft]);
            }
            startRef.current = null;
            setDraft(null);
          }}
          onPointerLeave={() => {
            startRef.current = null;
            setDraft(null);
          }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[var(--mid)]">
          {boxes.length === 0
            ? "Draw at least 1 redaction box to enable approval."
            : `${boxes.length} redaction box(es) applied.`}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setBoxes([])}
            className="gk-btn-outline gk-btn-sm"
          >
            <Eraser className="w-3.5 h-3.5" />
            Clear
          </button>
          <button
            type="button"
            disabled={boxes.length === 0}
            onClick={() => onSubmit(boxes.length)}
            className="gk-btn-primary gk-btn-sm"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Apply Mask &amp; Promote to Private Storage
          </button>
        </div>
      </div>
    </div>
  );
}
