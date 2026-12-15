// /landlord/[escrow] — read-only page for the landlord of a Trustless Work escrow (docs/10 §6).
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CopyLink } from "@/components/CopyLink";
import { addressUrl } from "@/components/TxLink";
import { formatDate, formatUsdc } from "@/lib/format";
import type { MonthState } from "@/lib/escrow";
import { LOCALE } from "@/lib/i18n";
import { getLang } from "@/server/lang";
import { landlordView } from "@/server/landlord";

export const metadata: Metadata = { title: "Landlord view — Rentstar" };

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

const STATE_CLS: Record<MonthState, string> = {
  scheduled: "bg-navy-800 text-slate-300",
  funded: "bg-risk/15 text-amber-200",
  approved: "bg-navy-600 text-slate-100",
  released: "bg-covered/15 text-green-200",
};

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-mono text-gold-300 hover:underline">
      {children}
    </a>
  );
}

async function Body({ params }: { params: Promise<{ escrow: string }> }) {
  const { escrow: id } = await params;
  await connection();
  const { lang, t } = await getLang();
  const locale = LOCALE[lang];
  const v = await landlordView(id);
  const footer = (
    <div className="mt-8 flex flex-wrap items-center gap-4 text-sm">
      <CopyLink k="copy.page" />
      <Link href="/" className="text-gold-300 hover:underline">
        {t("what.is")}
      </Link>
    </div>
  );
  if (!v) {
    return (
      <div lang={lang}>
        <div className="rounded-2xl border border-navy-800 bg-navy-900 p-8">
          <h1 className="font-display text-3xl font-semibold text-white">{t("ll.none.title")}</h1>
          <p className="mt-3 text-slate-300">{t("ll.none.body")}</p>
        </div>
        {footer}
      </div>
    );
  }
  const { escrow: e, obligation: o, months } = v;
  const deposit = e.milestones[0];
  const released = months.filter((m) => m.released).reduce((a, m) => a + m.amount, 0n);
  const waiting = months.filter((m) => m.funded && !m.released).length;
  return (
    <div lang={lang}>
      <header>
        <p className="text-sm text-slate-400">{t("ll.label")}</p>
        <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight text-white">{o?.memo || t("ll.title")}</h1>
        <p className="mt-3 max-w-2xl text-slate-300">
          {t("ll.body")} <Ext href={addressUrl(e.receiver)}>{short(e.receiver)}</Ext>.
        </p>
      </header>

      <dl className="mt-8 grid grid-cols-2 gap-6 border-y border-navy-800 py-6 sm:grid-cols-4">
        <div>
          <dd className="font-display text-3xl font-semibold text-white tabular-nums">{formatUsdc(released, { unit: false, locale })}</dd>
          <dt className="text-sm text-slate-400">{t("ll.released")}</dt>
        </div>
        <div>
          <dd className="font-display text-3xl font-semibold text-white tabular-nums">
            {e.balance !== null ? formatUsdc(BigInt(e.balance), { unit: false, locale }) : "–"}
          </dd>
          <dt className="text-sm text-slate-400">{t("ll.balance")}</dt>
        </div>
        <div>
          <dd className="font-display text-3xl font-semibold text-white tabular-nums">{waiting}</dd>
          <dt className="text-sm text-slate-400">{t("ll.waiting")}</dt>
        </div>
        <div>
          <dd className="font-display text-3xl font-semibold text-white tabular-nums">
            {deposit ? formatUsdc(BigInt(deposit.amount), { unit: false, locale }) : "–"}
          </dd>
          <dt className="text-sm text-slate-400">{t("ll.deposit")}</dt>
        </div>
      </dl>

      {o ? (
        <div className="mt-8 overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="mb-3 text-left text-slate-400">
              {t("ll.caption", { n: o.count, amount: `${Number(o.amount_local).toLocaleString(locale)} ${o.currency}` })}
            </caption>
            <thead className="text-left text-slate-400">
              <tr className="border-b border-navy-800">
                <th className="py-2 font-normal">{t("ll.col.month")}</th>
                <th className="py-2 font-normal">{t("ll.col.due")}</th>
                <th className="py-2 text-right font-normal">{t("ll.col.amount")}</th>
                <th className="py-2 pl-6 font-normal">{t("ll.col.status")}</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.k} className="border-b border-navy-800/60">
                  <td className="py-3 text-slate-200">{m.k + 1}</td>
                  <td className="py-3 text-slate-200">{formatDate(m.due, { locale })}</td>
                  <td className="py-3 text-right text-white tabular-nums">{formatUsdc(m.amount, { locale })}</td>
                  <td className="py-3 pl-6">
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATE_CLS[m.state]}`}>{t(`ll.st.${m.state}`)}</span>
                    <span className="ml-2 text-xs text-slate-500">{t(`ll.st.${m.state}.note`)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-8 text-slate-300">{t("ll.noVault")}</p>
      )}

      <p className="mt-6 text-xs text-slate-500">
        {t("ll.foot")} {t("ll.escrow")}{" "}
        <Ext href={addressUrl(e.contractId)}>{short(e.contractId)}</Ext>
        {v.vault && (
          <>
            , {t("ll.vault")} <Ext href={addressUrl(v.vault)}>{short(v.vault)}</Ext>
          </>
        )}
        .
      </p>
      {footer}
    </div>
  );
}

export default function LandlordPage({ params }: PageProps<"/landlord/[escrow]">) {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-navy-900" aria-busy="true" aria-label="Loading the escrow" />}>
        <Body params={params} />
      </Suspense>
    </main>
  );
}
