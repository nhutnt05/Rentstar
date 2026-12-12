import Link from "next/link";
import { StarMark } from "@/components/Logo";

const bullets = [
  { title: "Priced in pesos or lira", body: "Rent stays in CLP, TRY or ARS. Rentstar converts at the Reflector oracle price when it pays." },
  { title: "Reserve enforced on-chain", body: "The next months of rent stay liquid. The contract rejects any withdrawal or yield move that would break it." },
  { title: "Paid on time via escrow", body: "A keeper pays each month to the landlord, or into a Trustless Work escrow, and you get the receipt." },
];

const steps = [
  "Deposit USDC into your vault",
  "Register the rent: amount in local currency, monthly",
  "The vault keeps the reserve liquid and can earn yield on the rest",
  "Each month the rent is paid, never late, never partial",
];

export default function Home() {
  return (
    <main className="flex-1">
      <section className="mx-auto max-w-6xl px-6 pb-16 pt-20">
        <StarMark className="h-12 w-12 text-gold-400" />
        <h1 className="mt-6 max-w-3xl text-4xl font-semibold leading-tight tracking-tight text-white sm:text-5xl">
          Your rent, never late, never partial — <span className="text-gold-400">in any currency.</span>
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-slate-300">
          Rentstar is a vault on Stellar that holds your rent reserve in USDC, priced in your landlord&apos;s currency, with the
          rules enforced by the contract.
        </p>
        <div className="mt-8 flex gap-3">
          <Link href="/app" className="rounded-full bg-gold-400 px-6 py-3 font-semibold text-navy-950 hover:bg-gold-300">
            Open the app
          </Link>
          <Link href="#how" className="rounded-full border border-navy-600 px-6 py-3 text-slate-200 hover:border-gold-400">
            How it works
          </Link>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 sm:grid-cols-3">
        {bullets.map((b) => (
          <div key={b.title} className="rounded-2xl border border-navy-700 bg-navy-900 p-6">
            <h2 className="font-semibold text-gold-300">{b.title}</h2>
            <p className="mt-2 text-sm text-slate-300">{b.body}</p>
          </div>
        ))}
      </section>

      <section id="how" className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-2xl font-semibold text-white">How it works</h2>
        <ol className="mt-6 grid gap-3 sm:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s} className="rounded-xl border border-navy-700 bg-navy-900 p-5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold-500/20 font-semibold text-gold-300">
                {i + 1}
              </span>
              <p className="mt-3 text-sm text-slate-200">{s}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-xs text-slate-400">Stellar testnet demo. FX: mock mirroring Reflector mainnet.</p>
      </section>
    </main>
  );
}
