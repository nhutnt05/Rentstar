"use client";
// Landing "On the record" (docs/10 §3): live figures read from the demo vault on Stellar testnet,
// each with a link a judge can check on the explorer.
import Link from "next/link";
import { useApi, type StateJson } from "@/lib/api";
import type { ActivityJson } from "@/lib/activity";
import { formatUsdc } from "@/lib/format";
import { addressUrl, txUrl } from "@/components/TxLink";

function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

function Pill({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target={href.startsWith("http") ? "_blank" : undefined}
      rel="noopener noreferrer"
      className="rounded-full border border-navy-700 px-3 py-1 text-xs text-slate-300 hover:border-gold-400 hover:text-gold-300"
    >
      {children}
    </a>
  );
}

export function OnTheRecord() {
  const state = useApi<StateJson>("/api/state", { refreshMs: 60_000 });
  const activity = useApi<ActivityJson>("/api/activity", { refreshMs: 60_000 });
  const s = state.data;
  const paid = (activity.data?.events ?? []).filter((e) => e.name === "Paid");
  const last = paid.at(-1) ?? null;
  const offline = Boolean(state.error) && !s;

  const stats: { label: string; value: string; sub?: React.ReactNode }[] = s
    ? [
        { label: "rent payments made", value: activity.data ? String(paid.length) : "…" },
        { label: "USDC in the vault", value: formatUsdc(BigInt(s.totalAssets), { unit: false }) },
        {
          label: "kept liquid for rent",
          value: s.required !== null ? formatUsdc(BigInt(s.required), { unit: false }) : "–",
          sub: "on-chain required_reserve()",
        },
        {
          label: "last payment",
          value: last ? timeAgo(last.at) : activity.data ? "none yet" : "…",
          sub: last ? (
            <Link href={`/receipt/${last.txHash}`} className="text-gold-300 hover:underline">
              See the receipt
            </Link>
          ) : undefined,
        },
      ]
    : [];

  return (
    <section aria-labelledby="record" className="mx-auto max-w-6xl px-6 py-16">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="record" className="font-display text-3xl font-medium text-white">
          On the record
        </h2>
        <p className="text-sm text-slate-400">
          {offline ? "The demo vault is unreachable right now." : "Live from the demo vault on Stellar testnet."}
        </p>
      </div>
      {!offline && (
        <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-8 border-y border-navy-800 py-8 lg:grid-cols-4">
          {(s ? stats : Array.from({ length: 4 }, () => null)).map((st, i) => (
            <div key={st?.label ?? i}>
              <dd className="font-display text-4xl font-semibold tracking-tight text-white tabular-nums">
                {st ? st.value : <span className="inline-block h-9 w-24 animate-pulse rounded bg-navy-800" />}
              </dd>
              <dt className="mt-1 text-sm text-slate-300">{st?.label ?? " "}</dt>
              {st?.sub && <p className="mt-0.5 text-xs text-slate-500">{st.sub}</p>}
            </div>
          ))}
        </dl>
      )}
      {s && (
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm text-slate-400">Check it yourself:</span>
          <Pill href={addressUrl(s.vault)}>Vault contract</Pill>
          <Pill href={addressUrl(s.contracts.priceAdapter)}>Price adapter</Pill>
          <Pill href={addressUrl(s.contracts.mockOracle)}>FX mirror of Reflector (mock)</Pill>
          <Pill href={addressUrl(s.contracts.mockYield)}>Yield pool (mock)</Pill>
          <Pill href={addressUrl(s.contracts.usdc)}>USDC</Pill>
          {last && <Pill href={txUrl(last.txHash)}>Latest rent payment</Pill>}
        </div>
      )}
    </section>
  );
}
