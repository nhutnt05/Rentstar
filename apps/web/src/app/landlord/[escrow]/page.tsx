// /landlord/[escrow] — read-only page for the landlord of a Trustless Work escrow (docs/10 §6).
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CopyLink } from "@/components/CopyLink";
import { addressUrl } from "@/components/TxLink";
import { formatDate, formatUsdc } from "@/lib/format";
import type { MonthState } from "@/lib/escrow";
import { landlordView } from "@/server/landlord";

export const metadata: Metadata = { title: "Landlord view — Rentstar" };

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

const STATE: Record<MonthState, { label: string; cls: string; note: string }> = {
  scheduled: { label: "Scheduled", cls: "bg-navy-800 text-slate-300", note: "not due yet" },
  funded: { label: "Funded", cls: "bg-risk/15 text-amber-200", note: "in the escrow, waiting for the tenant's approval" },
  approved: { label: "Approved", cls: "bg-navy-600 text-slate-100", note: "approved, waiting for release" },
  released: { label: "Released ✓", cls: "bg-covered/15 text-green-200", note: "sent to your wallet" },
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
  const v = await landlordView(id);
  if (!v) {
    return (
      <div className="rounded-2xl border border-navy-800 bg-navy-900 p-8">
        <h1 className="font-display text-3xl font-semibold text-white">This is not a Trustless Work escrow</h1>
        <p className="mt-3 text-slate-300">Check the contract address in the link your tenant sent you.</p>
      </div>
    );
  }
  const { escrow: e, obligation: o, months } = v;
  const deposit = e.milestones[0];
  const released = months.filter((m) => m.released).reduce((a, m) => a + m.amount, 0n);
  const waiting = months.filter((m) => m.funded && !m.released).length;
  return (
    <>
      <header>
        <p className="text-sm text-slate-400">Landlord view, read-only</p>
        <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight text-white">{o?.memo || "Rent escrow"}</h1>
        <p className="mt-3 max-w-2xl text-slate-300">
          Your tenant&apos;s Rentstar vault pays each month into this Trustless Work escrow. When the tenant approves a
          month, the escrow releases it to your wallet <Ext href={addressUrl(e.receiver)}>{short(e.receiver)}</Ext>.
        </p>
      </header>

      <dl className="mt-8 grid grid-cols-2 gap-6 border-y border-navy-800 py-6 sm:grid-cols-4">
        <div>
          <dd className="font-display text-3xl font-semibold text-white tabular-nums">{formatUsdc(released, { unit: false })}</dd>
          <dt className="text-sm text-slate-400">USDC released (before the 0.3% TW fee)</dt>
        </div>
        <div>
          <dd className="font-display text-3xl font-semibold text-white tabular-nums">
            {e.balance !== null ? formatUsdc(BigInt(e.balance), { unit: false }) : "–"}
          </dd>
          <dt className="text-sm text-slate-400">USDC in the escrow now</dt>
        </div>
        <div>
          <dd className="font-display text-3xl font-semibold text-white tabular-nums">{waiting}</dd>
          <dt className="text-sm text-slate-400">months waiting for release</dt>
        </div>
        <div>
          <dd className="font-display text-3xl font-semibold text-white tabular-nums">
            {deposit ? formatUsdc(BigInt(deposit.amount), { unit: false }) : "–"}
          </dd>
          <dt className="text-sm text-slate-400">security deposit (held until lease end)</dt>
        </div>
      </dl>

      {o ? (
        <div className="mt-8 overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="mb-3 text-left text-slate-400">
              {o.count} monthly payments of {Number(o.amount_local).toLocaleString("en-US")} {o.currency}, fixed in USDC when
              the escrow was created
            </caption>
            <thead className="text-left text-slate-400">
              <tr className="border-b border-navy-800">
                <th className="py-2 font-normal">Month</th>
                <th className="py-2 font-normal">Due</th>
                <th className="py-2 text-right font-normal">Amount</th>
                <th className="py-2 pl-6 font-normal">Status</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.k} className="border-b border-navy-800/60">
                  <td className="py-3 text-slate-200">{m.k + 1}</td>
                  <td className="py-3 text-slate-200">{formatDate(m.due)}</td>
                  <td className="py-3 text-right text-white tabular-nums">{formatUsdc(m.amount)}</td>
                  <td className="py-3 pl-6">
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATE[m.state].cls}`}>{STATE[m.state].label}</span>
                    <span className="ml-2 text-xs text-slate-500">{STATE[m.state].note}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-8 text-slate-300">No Rentstar vault pays into this escrow yet.</p>
      )}

      <p className="mt-6 text-xs text-slate-500">
        Read from the escrow contract on Stellar testnet (<code>get_escrow</code>) and the tenant&apos;s vault. Escrow{" "}
        <Ext href={addressUrl(e.contractId)}>{short(e.contractId)}</Ext>
        {v.vault && (
          <>
            , vault <Ext href={addressUrl(v.vault)}>{short(v.vault)}</Ext>
          </>
        )}
        . Trustless Work keeps a 0.3% fee on each release.
      </p>
    </>
  );
}

export default function LandlordPage({ params }: PageProps<"/landlord/[escrow]">) {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-navy-900" aria-busy="true" aria-label="Loading the escrow" />}>
        <Body params={params} />
      </Suspense>
      <div className="mt-8 flex flex-wrap items-center gap-4 text-sm">
        <CopyLink label="Copy link to this page" />
        <Link href="/" className="text-gold-300 hover:underline">
          What is Rentstar?
        </Link>
      </div>
    </main>
  );
}
