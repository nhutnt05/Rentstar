// /record/[vault] — public, shareable rent record (Day 11 feature 2): every rent payment a vault
// made, each linked to its transaction and receipt, so a tenant can show a new landlord a history
// anyone can check on the explorer. Server-rendered from the chain.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { StarMark } from "@/components/Logo";
import { CopyLink } from "@/components/CopyLink";
import { addressUrl, txUrl } from "@/components/TxLink";
import { formatDate, formatLocal, formatUsdc } from "@/lib/format";
import { LOCALE } from "@/lib/i18n";
import { daysLate, isOnTime, sortRows } from "@/lib/record";
import { getLang } from "@/server/lang";
import { readRecord } from "@/server/record";

export const metadata: Metadata = { title: "Rent record — Rentstar" };

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;
const isContract = (s: string) => /^C[A-Z2-7]{55}$/.test(s);

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <p className="whitespace-nowrap font-display text-3xl font-semibold tabular-nums">{value}</p>
      <p className="text-sm text-navy-950/65">{label}</p>
    </div>
  );
}

async function RecordBody({ params }: { params: Promise<{ vault: string }> }) {
  const { vault } = await params;
  await connection(); // reads the chain on every request
  const { lang, t } = await getLang();
  const locale = LOCALE[lang];
  const footer = (
    <>
      <div className="mt-6 flex flex-wrap items-center gap-4 text-sm">
        <CopyLink k="copy.record" />
        <Link href="/app?readonly" className="text-gold-300 hover:underline">
          {t("open.demo")}
        </Link>
      </div>
      <p className="mt-6 text-sm text-slate-400">{t("record.share")}</p>
    </>
  );
  const r = isContract(vault) ? await readRecord(vault).catch(() => null) : null;
  if (!r) {
    return (
      <div lang={lang}>
        <div className="rounded-2xl border border-navy-800 bg-navy-900 p-8">
          <h1 className="font-display text-3xl font-semibold text-white">{t("record.none.title")}</h1>
          <p className="mt-3 text-slate-300">{t("record.none.body")}</p>
        </div>
        {footer}
      </div>
    );
  }
  const s = r.summary;
  const rows = sortRows(r.rows);
  return (
    <div lang={lang}>
    <article className="rounded-2xl bg-[#f7f3e8] p-7 text-navy-950 shadow-[0_30px_80px_-30px_rgba(240,199,94,0.35)] sm:p-10">
      <header className="flex items-start justify-between gap-4 border-b border-dashed border-navy-950/25 pb-5">
        <div>
          <p className="text-sm text-navy-950/60">{t("record.label")}</p>
          <h1 className="font-display text-3xl font-semibold">
            {s.withDetails === 0
              ? t("record.empty")
              : s.late === 0
                ? t("record.all")
                : t("record.some", { on: s.onTime, n: s.withDetails })}
          </h1>
          <p className="mt-1 text-sm text-navy-950/70">
            {t("record.vault")}{" "}
            <a href={addressUrl(r.vault)} target="_blank" rel="noopener noreferrer" className="font-mono underline-offset-2 hover:underline">
              {short(r.vault)}
            </a>
          </p>
        </div>
        <StarMark className="h-9 w-9 shrink-0 text-gold-600" />
      </header>

      <div className="grid grid-cols-2 gap-6 py-6 sm:grid-cols-4">
        <Stat value={String(s.settledOnChain)} label={t("record.settled")} />
        <Stat value={String(s.currentStreak)} label={t("record.streak")} />
        <Stat value={formatUsdc(s.totalUsdc, { unit: false, locale })} label={t("record.total")} />
        <Stat value={String(s.remaining)} label={t("record.remaining")} />
      </div>

      <p
        className={`mb-6 rounded-lg px-4 py-3 text-sm ${
          r.coveredNow ? "bg-[#1f7a46]/10 text-[#1f5f3a]" : "bg-[#b45309]/10 text-[#8a4208]"
        }`}
      >
        {r.coveredNow
          ? t("record.covered", { d: r.horizonDays })
          : t("record.short", { d: r.horizonDays })}
      </p>

      {rows.length === 0 ? (
        <p className="border-t border-dashed border-navy-950/25 pt-5 text-sm text-navy-950/70">
          {t("record.noRows")}
        </p>
      ) : (
        <div className="overflow-x-auto border-t border-dashed border-navy-950/25 pt-4">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">{t("record.caption")}</caption>
            <thead className="text-navy-950/60">
              <tr>
                <th scope="col" className="py-2 pr-3 font-normal">{t("record.col.payment")}</th>
                <th scope="col" className="py-2 pr-3 font-normal">{t("record.col.due")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">{t("record.col.amount")}</th>
                <th scope="col" className="py-2 pr-3 font-normal">{t("record.col.status")}</th>
                <th scope="col" className="py-2 font-normal">{t("record.col.proof")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const late = daysLate(row);
                return (
                  <tr key={`${row.txHash}-${row.obligationId}-${row.k}`} className="border-t border-navy-950/10 align-top">
                    <td className="py-2.5 pr-3">
                      {row.memo || t("record.obligation", { id: row.obligationId })}
                      <span className="block text-xs text-navy-950/60">
                        {t("record.kOfN", { k: row.k + 1, n: row.count })}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">{formatDate(row.due, { year: true, locale })}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {formatLocal(row.amountLocal, row.localDecimals, row.currency, { code: true })}
                      <span className="block text-xs text-navy-950/60">{formatUsdc(row.usdc, { locale })}</span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={`font-semibold ${isOnTime(row) ? "text-[#1f7a46]" : "text-[#b45309]"}`}>
                        {isOnTime(row) ? t("record.onTime") : t("record.late", { d: late })}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <Link href={`/receipt/${row.txHash}`} className="underline underline-offset-2">
                        {t("record.receipt")}
                      </Link>
                      <a href={txUrl(row.txHash)} target="_blank" rel="noopener noreferrer" className="ml-3 font-mono text-xs text-navy-950/70 hover:underline">
                        {short(row.txHash)}
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-5 text-xs text-navy-950/60">{t("record.foot")}</p>
    </article>
    {footer}
    </div>
  );
}

export default function RecordPage({ params }: PageProps<"/record/[vault]">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <Suspense
        fallback={<div className="h-96 animate-pulse rounded-2xl bg-navy-900" aria-busy="true" aria-label="Loading the rent record" />}
      >
        <RecordBody params={params} />
      </Suspense>
    </main>
  );
}
