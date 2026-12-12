import type { ReactNode } from "react";

/** Placeholder until the page is built (Day 6–8). */
export function Stub({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
      <h1 className="text-2xl font-semibold text-white">{title}</h1>
      <div className="mt-4 rounded-xl border border-dashed border-navy-600 bg-navy-900 p-6 text-slate-300">
        {children ?? "Coming soon."}
      </div>
    </main>
  );
}
