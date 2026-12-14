"use client";
// Landing "Try it" (docs/10 §2): no wallet. Price = Reflector mainnet from /api/oracle; every figure
// below is computed by the engine (lib/rentCalc.ts), never typed in.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useApi, type OracleRowJson } from "@/lib/api";
import { formatDateTime, formatUsdc, parseDecimal } from "@/lib/format";
import { rentCalc } from "@/lib/rentCalc";
import { LOCAL_DECIMALS } from "@/components/actions/obligationForm";

const PRESETS: Record<string, { amount: string; city: string }> = {
  CLP: { amount: "450000", city: "Santiago" },
  TRY: { amount: "25000", city: "Istanbul" },
  ARS: { amount: "600000", city: "Buenos Aires" },
};

/** "450,000 CLP": the code, not "$", so pesos are never read as dollars. */
function localWithCode(minor: bigint, dec: number, code: string): string {
  const unit = 10n ** BigInt(dec);
  const whole = new Intl.NumberFormat("en-US").format(minor / unit);
  const frac = dec > 0 && minor % unit !== 0n ? "." + (minor % unit).toString().padStart(dec, "0") : "";
  return `${whole}${frac} ${code}`;
}

const field =
  "block w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2.5 text-white tabular-nums placeholder:text-slate-500 focus:border-gold-400 focus:outline-none";

export function RentCalculator() {
  const oracle = useApi<{ rows: OracleRowJson[] }>("/api/oracle", { refreshMs: 0 });
  const [currency, setCurrency] = useState("CLP");
  const [amount, setAmount] = useState(PRESETS.CLP.amount);
  const [months, setMonths] = useState("12");

  const row = oracle.data?.rows.find((r) => r.currency === currency) ?? null;
  const dec = LOCAL_DECIMALS[currency] ?? 0;
  const local = parseDecimal(amount, dec);
  const n = /^\d+$/.test(months) ? Number(months) : NaN;
  const monthsOk = n >= 1 && n <= 36;

  const result = useMemo(() => {
    if (!row || local === null || local <= 0n || !monthsOk) return null;
    const p = row.mainnet ?? { price: row.price, timestamp: row.timestamp };
    return {
      calc: rentCalc({
        currency,
        amountLocal: local,
        localDecimals: dec,
        months: n,
        price: { price: BigInt(p.price), decimals: row.decimals, timestamp: BigInt(p.timestamp) },
        now: BigInt(p.timestamp), // price time as "today": pure, and the first due is 10 days later
      }),
      at: p.timestamp,
      source: row.mainnet ? "Reflector mainnet" : row.source,
    };
  }, [row, local, monthsOk, n, currency, dec]);

  return (
    <div className="grid gap-8 rounded-2xl border border-navy-800 bg-navy-900 p-6 sm:p-8 lg:grid-cols-[1fr_1.1fr]">
      <div>
        <h2 className="font-display text-3xl font-medium text-white">What would your rent cost in USDC?</h2>
        <p className="mt-3 text-slate-300">Type your monthly rent. No wallet, live oracle price.</p>
        <div className="mt-6 grid grid-cols-[6.5rem_1fr] gap-3 sm:grid-cols-[6.5rem_1fr_6.5rem]">
          <label className="text-sm text-slate-300">
            Currency
            <select
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                setAmount(PRESETS[e.target.value]?.amount ?? "");
              }}
              className={`${field} mt-1`}
            >
              {Object.keys(PRESETS).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="text-sm text-slate-300">
            Monthly rent
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${field} mt-1`} />
          </label>
          <label className="text-sm text-slate-300">
            Months
            <input inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} className={`${field} mt-1`} />
          </label>
        </div>
        {amount !== "" && (local === null || local <= 0n) && (
          <p className="mt-2 text-xs text-amber-200">Enter an amount above 0 with at most {dec} decimals.</p>
        )}
        {months !== "" && !monthsOk && <p className="mt-2 text-xs text-amber-200">Choose 1 to 36 months.</p>}
      </div>

      <div className="flex flex-col justify-between rounded-xl bg-navy-950/60 p-6" aria-live="polite">
        {oracle.error ? (
          <p className="text-amber-200">The price feed is unreachable right now ({oracle.error}).</p>
        ) : !result ? (
          <p className="text-slate-400">{oracle.data ? "Fill in the rent to see the numbers." : "Reading the oracle price…"}</p>
        ) : (
          <>
            <dl className="space-y-5">
              <div>
                <dt className="text-sm text-slate-400">
                  {local !== null && localWithCode(local, dec, currency)} a month is
                </dt>
                <dd className="font-display text-5xl font-semibold tracking-tight text-white tabular-nums">
                  {formatUsdc(result.calc.perMonth)}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-4 border-t border-navy-800 pt-4">
                <div>
                  <dt className="text-sm text-slate-400">Rentstar keeps liquid</dt>
                  <dd className="text-xl font-semibold text-gold-300 tabular-nums">{formatUsdc(result.calc.keptLiquid)}</dd>
                  <p className="mt-1 text-xs text-slate-400">next 35 days, plus an 8% cushion against FX moves</p>
                </div>
                <div>
                  <dt className="text-sm text-slate-400">Whole lease, {n} months</dt>
                  <dd className="text-xl font-semibold text-white tabular-nums">{formatUsdc(result.calc.wholeLease)}</dd>
                  <p className="mt-1 text-xs text-slate-400">at today&apos;s rate; the rest can earn yield until due</p>
                </div>
              </div>
            </dl>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                {result.source} price, {formatDateTime(result.at)}. Computed by the Rentstar engine.
              </p>
              <Link href="/app?readonly" className="rounded-full bg-gold-400 px-4 py-2 text-sm font-semibold text-navy-950 hover:bg-gold-300">
                See it in the demo vault
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
