export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-4"
    >
      <span className="sr-only">Loading page…</span>
      <div className="h-8 w-56 rounded-lg bg-[var(--surface2)] animate-pulse" />
      <div className="h-4 w-80 max-w-full rounded bg-[var(--surface2)] animate-pulse" />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
        <div className="h-36 rounded-xl bg-[var(--surface2)] animate-pulse" />
        <div className="h-36 rounded-xl bg-[var(--surface2)] animate-pulse" />
        <div className="h-36 rounded-xl bg-[var(--surface2)] animate-pulse" />
      </div>
    </div>
  );
}
