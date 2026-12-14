import Link from "next/link";
import { StarMark } from "@/components/Logo";
import { OnTheRecord } from "@/components/landing/OnTheRecord";
import { RentCalculator } from "@/components/landing/RentCalculator";

// Landing (docs/04 "/"). The hero is a rent receipt: the one picture of what Rentstar does —
// months already paid carry the PAID stamp, the next ones are held liquid, the rest earn yield.
// Figures are an illustrative example (seed lease, 2026-12-08 CLP rate, docs/06), labelled as such.

type Row = { due: string; status: "paid" | "held" | "yield" };
const rows: Row[] = [
  { due: "Jan 10", status: "paid" },
  { due: "Feb 9", status: "paid" },
  { due: "Mar 11", status: "held" },
  { due: "Apr 10", status: "yield" },
  { due: "May 10", status: "yield" },
  { due: "Jun 9", status: "yield" },
];

const statusText: Record<Row["status"], string> = {
  paid: "",
  held: "Held in reserve",
  yield: "Earning yield",
};

function Receipt() {
  return (
    <figure
      aria-label="Example rent receipt"
      className="relative rounded-2xl bg-[#f7f3e8] p-6 text-navy-950 shadow-[0_30px_80px_-30px_rgba(240,199,94,0.35)] sm:p-8"
    >
      <div className="flex items-start justify-between gap-4 border-b border-dashed border-navy-950/25 pb-4">
        <div>
          <p className="font-display text-xl font-semibold">Rent, Santiago</p>
          <p className="text-sm text-navy-950/70">45,000 CLP every month, paid from USDC</p>
        </div>
        <StarMark className="h-7 w-7 shrink-0 text-gold-600" />
      </div>
      <ol className="divide-y divide-navy-950/10">
        {rows.map((r, i) => (
          <li key={r.due} className="flex items-center justify-between gap-3 py-2.5">
            <span className="w-16 text-sm text-navy-950/70">{r.due}</span>
            <span className="flex-1 font-display text-lg tabular-nums">45,000 CLP</span>
            {r.status === "paid" ? (
              <span
                className="stamp-in inline-block rounded border-2 border-[#1f7a46] px-2 text-xs leading-5 font-bold tracking-wider text-[#1f7a46]"
                style={{ animationDelay: `${300 + i * 260}ms` }}
              >
                PAID ✓
              </span>
            ) : (
              <span className={`text-xs ${r.status === "held" ? "font-semibold text-navy-900" : "text-navy-950/60"}`}>
                {statusText[r.status]}
              </span>
            )}
          </li>
        ))}
      </ol>
      <figcaption className="mt-4 border-t border-dashed border-navy-950/25 pt-4 text-sm">
        <p className="flex justify-between gap-3">
          <span>Next 35 days kept liquid</span>
          <span className="font-semibold tabular-nums">47.25 USDC</span>
        </p>
        <p className="mt-1 text-xs text-navy-950/60">Example at the Dec 8 CLP rate. The contract refuses any move below it.</p>
      </figcaption>
    </figure>
  );
}

const promises = [
  {
    title: "Priced in your landlord's currency",
    body: "Rent stays in pesos or lira. Rentstar converts at the Reflector oracle price on the day it pays.",
  },
  {
    title: "The reserve is a rule, not a promise",
    body: "The next payments stay liquid. The contract rejects any withdrawal or yield move that would break that.",
  },
  {
    title: "Paid on time, with a receipt",
    body: "A keeper pays each month to the landlord or into a Trustless Work escrow. Every payment links to its transaction.",
  },
];

const steps = [
  { title: "Sign in", body: "With Freighter, or a passkey on your phone. No seed phrase needed." },
  { title: "Deposit USDC", body: "Into a vault only you can withdraw from." },
  { title: "Add your rent", body: "Amount in local currency, due date, number of months." },
  { title: "Relax", body: "The reserve stays liquid, the rest earns yield, rent goes out on time." },
];

export default function Home() {
  return (
    <main className="flex-1">
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 pt-16 pb-20 lg:grid-cols-[1.1fr_0.9fr] lg:pt-24">
        <div>
          <h1 className="font-display text-5xl leading-[1.05] font-semibold tracking-tight text-white sm:text-6xl">
            Rent that is never late, in any currency.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300">
            Rentstar is a vault on Stellar. You keep USDC, your landlord is paid in pesos or lira, and the contract keeps the
            next months of rent untouchable.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href="/app?readonly"
              className="rounded-full bg-gold-400 px-6 py-3 font-semibold text-navy-950 hover:bg-gold-300"
            >
              See the live demo vault
            </Link>
            <Link href="/app?readonly&try" className="rounded-full border border-navy-600 px-6 py-3 text-slate-100 hover:border-gold-400">
              Try it on your own vault
            </Link>
          </div>
          <p className="mt-4 max-w-xl text-sm text-slate-400">
            The demo vault needs no wallet. Your own vault takes a passkey (no extension, no XLM) or Freighter, about two
            minutes, with test USDC from us. Stellar testnet.
          </p>
        </div>
        <Receipt />
      </section>

      <section id="try" className="mx-auto max-w-6xl px-6 pb-4">
        <RentCalculator />
      </section>

      <OnTheRecord />

      <section className="mx-auto max-w-6xl px-6">
        <div className="grid gap-10 border-t border-navy-800 pt-12 sm:grid-cols-3">
          {promises.map((p) => (
            <div key={p.title}>
              <h2 className="font-display text-xl font-medium text-gold-300">{p.title}</h2>
              <p className="mt-3 leading-relaxed text-slate-300">{p.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="font-display text-3xl font-medium text-white">Four steps, then it runs itself</h2>
        <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title} className="relative pl-12">
              <span className="absolute top-0 left-0 font-display text-3xl font-semibold text-gold-400/80" aria-hidden>
                {i + 1}
              </span>
              <h3 className="font-semibold text-white">{s.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-300">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-24">
        <div className="flex flex-col gap-6 rounded-2xl border border-gold-400/25 bg-gradient-to-br from-navy-900 to-navy-950 p-8 sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div className="max-w-xl">
            <h2 className="font-display text-3xl font-medium text-white">Watch your own vault pay rent</h2>
            <p className="mt-3 text-slate-300">
              Create a passkey, get test USDC, add a rent and fast-forward to the due date. The contract pays and you get a
              public receipt. About two minutes, on Stellar testnet.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Link href="/app?readonly&try" className="rounded-full bg-gold-400 px-6 py-3 font-semibold text-navy-950 hover:bg-gold-300">
              Try it on your own vault
            </Link>
            <Link href="/app?readonly" className="rounded-full border border-navy-600 px-6 py-3 text-slate-100 hover:border-gold-400">
              See the demo vault
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
