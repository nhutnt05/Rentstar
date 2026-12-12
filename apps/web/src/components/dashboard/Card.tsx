import type { ReactNode } from "react";

export function Card({
  title,
  aside,
  children,
  className = "",
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-navy-800 bg-navy-900 p-5 ${className}`} aria-label={title}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-wide text-slate-300 uppercase">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Grey placeholder block (loading state). */
export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-navy-800 ${className}`} />;
}

/** Card-shaped loading placeholder; `lines` rough rows of content. */
export function SkeletonCard({ title, lines = 3, className = "" }: { title: string; lines?: number; className?: string }) {
  return (
    <Card title={title} className={className}>
      <div aria-busy="true" aria-live="polite" className="space-y-3">
        <span className="sr-only">Loading {title}…</span>
        <SkeletonBlock className="h-10 w-2/3" />
        {Array.from({ length: lines }, (_, i) => (
          <SkeletonBlock key={i} className={`h-4 ${i % 2 ? "w-1/2" : "w-5/6"}`} />
        ))}
      </div>
    </Card>
  );
}
