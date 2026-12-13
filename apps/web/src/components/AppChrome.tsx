import type { ReactNode } from "react";
import { PasskeyConnect } from "./PasskeyPanel";

/** Page frame for /app/* screens: title row (+ optional right side) and stacked content. */
export function PageShell({ title, header, children }: { title: string; header?: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-white">{title}</h1>
        {header}
      </div>
      <div className="space-y-4">{children}</div>
    </main>
  );
}

export function Banner({ tone, children }: { tone: "red" | "amber" | "green" | "slate"; children: ReactNode }) {
  const cls = {
    red: "bg-short/10 text-red-200 border-short/30",
    amber: "bg-risk/10 text-amber-200 border-risk/30",
    green: "bg-covered/10 text-green-200 border-covered/30",
    slate: "bg-navy-800 text-slate-200 border-navy-700",
  }[tone];
  return (
    <div role={tone === "red" || tone === "amber" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  );
}

export function NotConnected({
  onConnect,
  onPreview,
  what = "see your vault",
}: {
  onConnect: () => void;
  onPreview?: () => void;
  what?: string;
}) {
  return (
    <section className="rounded-2xl border border-navy-800 bg-navy-900 p-10 text-center">
      <p className="text-4xl" aria-hidden>
        ⭐
      </p>
      <h2 className="mt-3 font-display text-2xl font-semibold text-white">Connect your wallet to {what}</h2>
      <p className="mx-auto mt-2 max-w-md text-slate-300">
        Rentstar reads your rent reserve, upcoming payments and FX rates from Stellar testnet. Use Freighter set to
        Testnet, or a passkey (no extension: a smart account whose fees Rentstar pays).
      </p>
      <button
        onClick={onConnect}
        className="mt-6 rounded-full bg-gold-400 px-5 py-2.5 font-semibold text-navy-950 hover:bg-gold-300"
      >
        Connect wallet
      </button>
      <PasskeyConnect />
      {onPreview && (
        <p className="mt-4">
          <button onClick={onPreview} className="text-sm text-gold-300 underline-offset-2 hover:underline">
            No wallet? View the demo vault read-only
          </button>
        </p>
      )}
    </section>
  );
}
