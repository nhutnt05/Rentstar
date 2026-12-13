// /receipt/[tx] — public, shareable rent receipt (docs/10 §5). Server-rendered from the chain.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { StarMark } from "@/components/Logo";
import { CopyLink } from "@/components/CopyLink";
import { addressUrl, txUrl } from "@/components/TxLink";
import { formatDate, formatUsdc } from "@/lib/format";
import { findReceipt, isTxHash } from "@/server/receipt";

export const metadata: Metadata = { title: "Rent receipt — Rentstar" };

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

function localWithCode(minor: bigint, dec: number, code: string): string {
  const unit = 10n ** BigInt(dec);
  const whole = new Intl.NumberFormat("en-US").format(minor / unit);
  const frac = dec > 0 && minor % unit !== 0n ? "." + (minor % unit).toString().padStart(dec, "0") : "";
  return `${whole}${frac} ${code}`;
}

async function ReceiptBody({ params }: { params: Promise<{ tx: string }> }) {
  const { tx } = await params;
  await connection(); // reads the chain on every request
  const r = isTxHash(tx) ? await findReceipt(tx) : null;
  if (!r) {
    return (
      <div className="rounded-2xl border border-navy-800 bg-navy-900 p-8">
        <h1 className="font-display text-3xl font-semibold text-white">No Rentstar payment in this transaction</h1>
        <p className="mt-3 text-slate-300">
          Receipts exist for rent paid by a Rentstar vault. Check the hash, or open the transaction on the explorer.
        </p>
        {isTxHash(tx) && (
          <a href={txUrl(tx)} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-gold-300 hover:underline">
            Open {short(tx)} on stellar.expert
          </a>
        )}
      </div>
    );
  }
  const late = r.onTime ? 0n : (r.paidAt - r.due + 86_399n) / 86_400n;
  return (
    <article className="relative rounded-2xl bg-[#f7f3e8] p-7 text-navy-950 shadow-[0_30px_80px_-30px_rgba(240,199,94,0.35)] sm:p-10">
      <header className="flex items-start justify-between gap-4 border-b border-dashed border-navy-950/25 pb-5">
        <div>
          <p className="text-sm text-navy-950/60">Rent receipt</p>
          <h1 className="font-display text-3xl font-semibold">{r.memo || `Obligation #${r.obligationId}`}</h1>
          <p className="mt-1 text-sm text-navy-950/70">
            Payment {r.k + 1} of {r.count}
          </p>
        </div>
        <StarMark className="h-9 w-9 shrink-0 text-gold-600" />
      </header>

      <div className="flex flex-wrap items-end justify-between gap-6 py-6">
        <div>
          <p className="font-display text-5xl font-semibold tracking-tight tabular-nums">
            {localWithCode(r.amountLocal, r.localDecimals, r.currency)}
          </p>
          <p className="mt-1 text-navy-950/70 tabular-nums">paid as {formatUsdc(r.usdc, { digits: 7 })}</p>
        </div>
        <span
          className={`inline-block -rotate-6 rounded border-[3px] px-3 py-1 text-lg font-bold tracking-wider ${
            r.onTime ? "border-[#1f7a46] text-[#1f7a46]" : "border-[#b45309] text-[#b45309]"
          }`}
        >
          {r.onTime ? "PAID ON TIME ✓" : `PAID ${late} D LATE`}
        </span>
      </div>

      <dl className="grid gap-x-8 gap-y-3 border-t border-dashed border-navy-950/25 pt-5 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-3">
          <dt className="text-navy-950/60">Due</dt>
          <dd>{formatDate(r.due)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-navy-950/60">Paid</dt>
          <dd>{formatDate(r.paidAt)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-navy-950/60">Paid to</dt>
          <dd>
            <a href={addressUrl(r.payee)} target="_blank" rel="noopener noreferrer" className="font-mono underline-offset-2 hover:underline">
              {short(r.payee)}
            </a>
            {r.payee.startsWith("C") && (
              <Link href={`/landlord/${r.payee}`} className="ml-2 text-xs text-navy-950/70 underline">
                escrow
              </Link>
            )}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-navy-950/60">From vault</dt>
          <dd>
            <a href={addressUrl(r.vault)} target="_blank" rel="noopener noreferrer" className="font-mono underline-offset-2 hover:underline">
              {short(r.vault)}
            </a>
          </dd>
        </div>
        <div className="flex justify-between gap-3 sm:col-span-2">
          <dt className="text-navy-950/60">Transaction</dt>
          <dd>
            <a href={txUrl(r.txHash)} target="_blank" rel="noopener noreferrer" className="font-mono underline-offset-2 hover:underline">
              {short(r.txHash)}
            </a>{" "}
            <span className="text-navy-950/60">ledger {r.ledger}, {new Date(r.closedAt).toUTCString()}</span>
          </dd>
        </div>
      </dl>
      <p className="mt-5 text-xs text-navy-950/60">
        Read from Stellar testnet: the vault&apos;s <code>Paid</code> event in this transaction. Dates use the vault clock
        (demo vaults can fast-forward it).
      </p>
    </article>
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
      <div className="mt-6 flex flex-wrap items-center gap-4 text-sm">
        <CopyLink />
        <Link href="/app?readonly" className="text-gold-300 hover:underline">
          Open the demo vault
        </Link>
      </div>
      <p className="mt-6 text-sm text-slate-400">
        Roadmap: a zero-knowledge &ldquo;proof of on-time rent&rdquo; built on these receipts, so a tenant can show a new
        landlord a payment history without revealing amounts.
      </p>
    </main>
  );
}
