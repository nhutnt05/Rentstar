"use client";
// Landing "On the record" (docs/10 §3): live figures read from the demo vault on Stellar testnet,
// each with a link a judge can check on the explorer.
import Link from "next/link";
import { useApi, type StateJson } from "@/lib/api";
import type { ActivityJson } from "@/lib/activity";
import { formatUsdc } from "@/lib/format";
import { formatXlm, MEASURED_PAY, RPW } from "@/lib/cost";
import { txUrl } from "@/components/TxLink";
import { LOCALE, makeT, type Lang, type T } from "@/lib/i18n";

function timeAgo(iso: string, t: T): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return t("ago.min", { n: Math.max(1, Math.round(s / 60)) });
  if (s < 86400) return t("ago.h", { n: Math.round(s / 3600) });
  return t("ago.d", { n: Math.round(s / 86400) });
}

export function OnTheRecord({ lang = "en" }: { lang?: Lang }) {
  const t = makeT(lang);
  const locale = LOCALE[lang];
  const state = useApi<StateJson>("/api/state", { refreshMs: 60_000 });
  const activity = useApi<ActivityJson>("/api/activity", { refreshMs: 60_000 });
  const s = state.data;
  const paid = (activity.data?.events ?? []).filter((e) => e.name === "Paid");
  const last = paid.at(-1) ?? null;
  const offline = Boolean(state.error) && !s;

  const stats: { label: string; value: string; sub?: React.ReactNode }[] = s
    ? [
        { label: t("rec.payments"), value: activity.data ? String(paid.length) : "…" },
        { label: t("rec.inVault"), value: formatUsdc(BigInt(s.totalAssets), { unit: false, locale }) },
        {
          label: t("rec.liquid"),
          value: s.required !== null ? formatUsdc(BigInt(s.required), { unit: false, locale }) : "–",
          sub: "on-chain required_reserve()",
        },
        {
          label: t("rec.last"),
          value: last ? timeAgo(last.at, t) : activity.data ? t("rec.none") : "…",
          sub: last ? (
            <Link href={`/receipt/${last.txHash}`} className="text-gold-300 hover:underline">
              {t("rec.receipt")}
            </Link>
          ) : undefined,
        },
      ]
    : [];

  return (
    <section aria-labelledby="record" className="mx-auto max-w-6xl px-6 py-16">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="record" className="font-display text-3xl font-medium text-white">
          {t("rec.title")}
        </h2>
        <p className="text-sm text-slate-400">
          {offline ? t("rec.offline") : t("rec.live")}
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
      <p className="mt-6 max-w-3xl text-sm leading-relaxed text-slate-300">
        {t("rec.cost", { pct: RPW.pct })}{" "}
        <a href={txUrl(MEASURED_PAY.tx)} target="_blank" rel="noopener noreferrer" className="text-gold-300 hover:underline">
          {t("rec.costTx", { xlm: formatXlm(MEASURED_PAY.feeStroops) })}
        </a>
        .{" "}
        <span className="text-slate-500">
          {t("rec.costNote")}{" "}
          <a href={RPW.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
            {RPW.source}
          </a>
        </span>
      </p>
    </section>
  );
}
