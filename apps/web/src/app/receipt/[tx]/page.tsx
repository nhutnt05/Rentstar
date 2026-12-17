// /receipt/[tx] — public, shareable rent receipt (docs/10 §5). Server-rendered from the chain, in the
// visitor's language (`lang` cookie, Day 11).
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { StarMark } from "@/components/Logo";
import { CopyLink } from "@/components/CopyLink";
import { addressUrl, txUrl } from "@/components/TxLink";
import { formatDate, formatLocal, formatUsdc } from "@/lib/format";
import { LOCALE } from "@/lib/i18n";
import { formatXlm, RPW, typicalTransferCost } from "@/lib/cost";
import { getLang } from "@/server/lang";
import { findReceipt, isTxHash } from "@/server/receipt";

export const metadata: Metadata = { title: "Rent receipt — Rentstar" };

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

async function ReceiptBody({ params }: { params: Promise<{ tx: string }> }) {
  const { tx } = await params;
  await connection(); // reads the chain on every request
  const { lang, t } = await getLang();
  const locale = LOCALE[lang];
  const r = isTxHash(tx) ? await findReceipt(tx) : null;
  const footer = (
    <>
      <div className="mt-6 flex flex-wrap items-center gap-4 text-sm">
        <CopyLink k="copy.receipt" />
        <Link href="/app?readonly" className="text-gold-300 hover:underline">
          {t("open.demo")}
        </Link>
      </div>
      <p className="mt-6 text-sm text-slate-400">{t("receipt.roadmap")}</p>
    </>
  );
  if (!r) {
    return (
      <div lang={lang}>
        <div className="rounded-2xl border border-navy-800 bg-navy-900 p-8">
          <h1 className="font-display text-3xl font-semibold text-white">{t("receipt.none.title")}</h1>
          <p className="mt-3 text-slate-300">{t("receipt.none.body")}</p>
          {isTxHash(tx) && (
            <a href={txUrl(tx)} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-gold-300 hover:underline">
              {t("receipt.none.open", { tx: short(tx) })}
            </a>
          )}
        </div>
        {footer}
      </div>
    );
  }
  const late = r.onTime ? 0n : (r.paidAt - r.due + 86_399n) / 86_400n;
  return (
    <div lang={lang}>
      <article className="relative rounded-2xl bg-[#f7f3e8] p-7 text-navy-950 shadow-[0_30px_80px_-30px_rgba(240,199,94,0.35)] sm:p-10">
        <header className="flex items-start justify-between gap-4 border-b border-dashed border-navy-950/25 pb-5">
          <div>
            <p className="text-sm text-navy-950/60">{t("receipt.label")}</p>
            <h1 className="font-display text-3xl font-semibold">{r.memo || t("record.obligation", { id: r.obligationId })}</h1>
            <p className="mt-1 text-sm text-navy-950/70">{t("receipt.payment", { k: r.k + 1, n: r.count })}</p>
          </div>
          <StarMark className="h-9 w-9 shrink-0 text-gold-600" />
        </header>

        <div className="flex flex-wrap items-end justify-between gap-6 py-6">
          <div>
            <p className="font-display text-5xl font-semibold tracking-tight tabular-nums">
              {formatLocal(r.amountLocal, r.localDecimals, r.currency, { code: true })}
            </p>
            <p className="mt-1 text-navy-950/70 tabular-nums">
              {t("receipt.paidAs", { usdc: formatUsdc(r.usdc, { digits: 7, locale }) })}
            </p>
          </div>
          <span
            className={`inline-block -rotate-6 rounded border-[3px] px-3 py-1 text-lg font-bold tracking-wider ${
              r.onTime ? "border-[#1f7a46] text-[#1f7a46]" : "border-[#b45309] text-[#b45309]"
            }`}
          >
            {r.onTime ? t("receipt.onTime") : t("receipt.late", { d: late })}
          </span>
        </div>

        <dl className="grid gap-x-8 gap-y-3 border-t border-dashed border-navy-950/25 pt-5 text-sm sm:grid-cols-2">
          <div className="flex justify-between gap-3">
            <dt className="text-navy-950/60">{t("receipt.due")}</dt>
            <dd>{formatDate(r.due, { locale })}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-navy-950/60">{t("receipt.paid")}</dt>
            <dd>{formatDate(r.paidAt, { locale })}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-navy-950/60">{t("receipt.to")}</dt>
            <dd>
              <a href={addressUrl(r.payee)} target="_blank" rel="noopener noreferrer" className="font-mono underline-offset-2 hover:underline">
                {short(r.payee)}
              </a>
              {r.payee.startsWith("C") && (
                <Link href={`/landlord/${r.payee}`} className="ml-2 text-xs text-navy-950/70 underline">
                  {t("receipt.escrow")}
                </Link>
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-navy-950/60">{t("receipt.from")}</dt>
            <dd>
              <a href={addressUrl(r.vault)} target="_blank" rel="noopener noreferrer" className="font-mono underline-offset-2 hover:underline">
                {short(r.vault)}
              </a>
            </dd>
          </div>
          <div className="flex justify-between gap-3 sm:col-span-2">
            <dt className="text-navy-950/60">{t("receipt.tx")}</dt>
            <dd>
              <a href={txUrl(r.txHash)} target="_blank" rel="noopener noreferrer" className="font-mono underline-offset-2 hover:underline">
                {short(r.txHash)}
              </a>{" "}
              <span className="text-navy-950/60">{t("receipt.ledger", { n: r.ledger, at: `${new Date(r.closedAt).toLocaleString(locale, { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC` })}</span>
            </dd>
          </div>
        </dl>
        <section aria-label={t("cost.title")} className="mt-5 rounded-xl bg-navy-950/5 p-4 text-sm">
          <h2 className="font-semibold">{t("cost.title")}</h2>
          <dl className="mt-2 grid gap-1.5">
            <div className="flex justify-between gap-3">
              <dt className="text-navy-950/70">{t("cost.network")}</dt>
              <dd className="tabular-nums">
                {r.feeStroops !== null ? (
                  `${formatXlm(r.feeStroops)} XLM`
                ) : (
                  <a href={txUrl(r.txHash)} target="_blank" rel="noopener noreferrer" className="underline">
                    {t("cost.gone")}
                  </a>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-navy-950/70">{t("cost.typical", { pct: RPW.pct })}</dt>
              <dd className="tabular-nums">≈ {formatUsdc(typicalTransferCost(r.usdc), { digits: 2, locale })}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-navy-950/60">
            {t("cost.note", { source: RPW.source })}{" "}
            <a href={RPW.url} target="_blank" rel="noopener noreferrer" className="underline">
              remittanceprices.worldbank.org
            </a>
          </p>
        </section>
        <Link
          href={`/record/${r.vault}`}
          className="mt-5 inline-block rounded-full bg-navy-950 px-4 py-2 text-sm font-semibold text-[#f7f3e8] hover:bg-navy-800"
        >
          {t("receipt.record")}
        </Link>
        <p className="mt-5 text-xs text-navy-950/60">{t("receipt.foot")}</p>
      </article>
      {footer}
    </div>
  );
}

export default function ReceiptPage({ params }: PageProps<"/receipt/[tx]">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <Suspense
        fallback={<div className="h-96 animate-pulse rounded-2xl bg-navy-900" aria-busy="true" aria-label="Loading the receipt" />}
      >
        <ReceiptBody params={params} />
      </Suspense>
    </main>
  );
}
