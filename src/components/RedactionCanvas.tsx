"use client";

import React, { useEffect, useRef, useState } from "react";
import { Eraser, FileUp, ShieldCheck } from "lucide-react";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RedactionSubmission {
  boxCount: number;
  redactedBlob?: Blob;
  externalRedactionConfirmed?: boolean;
  uploadedFile?: File;
}

export function RedactionCanvas({
  docId,
  docName,
  tutorName,
  busy = false,
  onSubmit,
}: {
  docId: string;
  docName: string;
  tutorName: string;
  busy?: boolean;
  onSubmit: (submission: RedactionSubmission) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const draftRef = useRef<Box | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const [mode, setMode] = useState<"LOADING" | "IMAGE" | "EXTERNAL">("LOADING");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 640, h: 400 });
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [externalConfirmed, setExternalConfirmed] = useState(false);

  // Load real private document bytes (image burns true black pixels onto exported PNG)
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    imgRef.current = null;
    setMode("LOADING");
    setLoadError(null);
    setBoxes([]);
    setDraft(null);
    draftRef.current = null;
    setUploadedFile(null);
    setExternalConfirmed(false);

    fetch(`/api/v1/tutor/documents/${encodeURIComponent(docId)}/download`, {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setLoadError("Could not load preview automatically — download original or upload a redacted copy.");
          setMode("EXTERNAL");
          return;
        }
        const ct = (res.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
        if (ct !== "image/jpeg" && ct !== "image/png") {
          setMode("EXTERNAL");
          return;
        }
        const blob = await res.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        const img = new window.Image();
        img.onload = () => {
          if (!active) return;
          const maxW = 900;
          const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
          setDims({
            w: Math.max(200, Math.round(img.naturalWidth * scale)),
            h: Math.max(150, Math.round(img.naturalHeight * scale)),
          });
          imgRef.current = img;
          setMode("IMAGE");
        };
        img.onerror = () => {
          if (!active) return;
          setLoadError("Preview image failed to decode — upload a manually redacted file instead.");
          setMode("EXTERNAL");
        };
        img.src = objectUrl;
      })
      .catch(() => {
        if (!active) return;
        setLoadError("Network error loading preview — download original or upload a redacted copy.");
        setMode("EXTERNAL");
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [docId]);

  useEffect(() => {
    if (mode !== "IMAGE") return;
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, dims.w, dims.h);
    ctx.drawImage(img, 0, 0, dims.w, dims.h);

    // Burn solid opaque black pixels over redacted regions (never translucent)
    boxes.forEach((b) => {
      ctx.fillStyle = "#000000";
      ctx.fillRect(b.x, b.y, b.w, b.h);
    });

    if (draft) {
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(draft.x, draft.y, draft.w, draft.h);
      ctx.strokeStyle = "#B84400";
      ctx.lineWidth = 2;
      ctx.strokeRect(draft.x, draft.y, draft.w, draft.h);
    }
  }, [mode, dims, boxes, draft]);

  const toCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(dims.w, ((e.clientX - rect.left) * dims.w) / rect.width)),
      y: Math.max(0, Math.min(dims.h, ((e.clientY - rect.top) * dims.h) / rect.height)),
    };
  };

  const handleImageSubmit = () => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || boxes.length === 0 || busy) return;

    // Re-render onto an offscreen canvas with only the image + opaque black boxes (no draft outline)
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = dims.w;
    exportCanvas.height = dims.h;
    const ctx = exportCanvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, dims.w, dims.h);
    boxes.forEach((b) => {
      ctx.fillStyle = "#000000";
      ctx.fillRect(b.x, b.y, b.w, b.h);
    });

    exportCanvas.toBlob(
      (blob) => {
        if (!blob) return;
        onSubmit({ boxCount: boxes.length, redactedBlob: blob });
      },
      "image/png",
      1
    );
  };

  if (mode === "LOADING") {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--mid)]">
        Loading private document for redaction…
      </div>
    );
  }

  if (mode === "EXTERNAL") {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-xs text-[var(--dark3)] space-y-2">
          <div className="font-bold text-[var(--dark)]">
            PDF / External Redaction Workflow — {tutorName} ({docName})
          </div>
          <p className="text-[var(--mid)] leading-relaxed">
            {loadError ||
              "PDFs cannot be permanently pixel-redacted directly in the browser canvas. Download the original file, mask the first 8 Aadhaar digits (or sensitive ID numbers) using a PDF editor, and upload the clean redacted copy below."}
          </p>
        </div>

        <div>
          <label
            htmlFor={`redact-upload-${docId}`}
            className="gk-btn-outline w-full text-xs flex items-center justify-center gap-2 cursor-pointer focus-within:ring-2 focus-within:ring-[var(--brand)] focus-within:ring-offset-1"
          >
            <FileUp className="w-3.5 h-3.5" />
            {uploadedFile ? `Selected: ${uploadedFile.name}` : "Upload Redacted JPEG / PNG / PDF"}
          </label>
          <input
            id={`redact-upload-${docId}`}
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setUploadedFile(f);
              e.target.value = "";
            }}
          />
        </div>

        {!uploadedFile && (
          <label className="flex items-start gap-2 rounded-lg border border-[var(--amber)]/30 bg-[var(--amber-light)]/50 p-3 text-xs text-[var(--dark3)] cursor-pointer">
            <input
              type="checkbox"
              checked={externalConfirmed}
              disabled={busy}
              onChange={(e) => setExternalConfirmed(e.target.checked)}
              className="mt-0.5 accent-[var(--brand)]"
            />
            <span>
              I confirm this document was already verified as properly masked externally and contains no unmasked Aadhaar digits.
            </span>
          </label>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy || (!uploadedFile && !externalConfirmed)}
            onClick={() =>
              onSubmit(
                uploadedFile
                  ? { boxCount: 1, uploadedFile }
                  : { boxCount: 0, externalRedactionConfirmed: true }
              )
            }
            className="gk-btn-primary gk-btn-sm"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {busy
              ? "Promoting…"
              : uploadedFile
              ? "Upload Redacted Copy & Promote"
              : "Confirm Masked & Promote"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-lg overflow-hidden border border-[var(--border)] bg-white">
        <canvas
          ref={canvasRef}
          width={dims.w}
          height={dims.h}
          aria-label={`Redaction canvas for ${tutorName}'s ${docName}. Drag rectangles to permanently mask sensitive digits.`}
          className="w-full h-auto cursor-crosshair touch-none block"
          onPointerDown={(e) => {
            if (busy) return;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            const p = toCoords(e);
            startRef.current = p;
            const next = { x: p.x, y: p.y, w: 0, h: 0 };
            draftRef.current = next;
            setDraft(next);
          }}
          onPointerMove={(e) => {
            if (!startRef.current || busy) return;
            const p = toCoords(e);
            const next = {
              x: Math.min(startRef.current.x, p.x),
              y: Math.min(startRef.current.y, p.y),
              w: Math.abs(p.x - startRef.current.x),
              h: Math.abs(p.y - startRef.current.y),
            };
            draftRef.current = next;
            setDraft(next);
          }}
          onPointerUp={() => {
            const finalDraft = draftRef.current;
            if (finalDraft && finalDraft.w > 10 && finalDraft.h > 8) {
              setBoxes((prev) => [...prev, finalDraft]);
            }
            startRef.current = null;
            draftRef.current = null;
            setDraft(null);
          }}
          onPointerCancel={() => {
            startRef.current = null;
            draftRef.current = null;
            setDraft(null);
          }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[var(--mid)]">
          {boxes.length === 0
            ? "Drag opaque black boxes over sensitive ID digits to burn them out permanently."
            : `${boxes.length} opaque redaction box(es) ready to burn into PNG export.`}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy || boxes.length === 0}
            onClick={() => setBoxes([])}
            className="gk-btn-outline gk-btn-sm"
          >
            <Eraser className="w-3.5 h-3.5" />
            Clear
          </button>
          <button
            type="button"
            disabled={busy || boxes.length === 0}
            onClick={handleImageSubmit}
            className="gk-btn-primary gk-btn-sm"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {busy ? "Saving…" : "Burn Mask & Promote to Private Storage"}
          </button>
        </div>
      </div>
    </div>
  );
}
