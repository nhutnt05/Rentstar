import { AmountUsdc } from "@/components/Amount";
import type { StateJson } from "@/lib/api";
import { formatBps, formatUsdc } from "@/lib/format";
import { Card } from "./Card";

const DAY = 86_400n;

/** Fraction of `max` as a CSS percentage (geometry only; amounts stay bigint). */
const pct = (v: bigint, max: bigint): string => `${Number((v * 10_000n) / max) / 100}%`;

export function ReserveGauge({ s }: { s: StateJson }) {
  const liquid = BigInt(s.liquid);
  const deployed = BigInt(s.deployed);
  const onChain = s.required !== null;
  const required = BigInt(s.required ?? s.requiredEngine);
  const met = liquid >= required;
  const gap = met ? liquid - required : required - liquid;
  const top = liquid > required ? liquid : required;
  const max = top > 0n ? (top * 115n) / 100n : 1n; // 15% headroom so the marker never sits on the edge

  return (
    <Card
      title="Reserve"
      aside={<span className="text-xs text-slate-400">{onChain ? "on-chain required_reserve()" : "engine estimate"}</span>}
    >
      <p className="font-display text-4xl font-semibold tracking-tight text-white">
        <AmountUsdc value={liquid} /> <span className="text-lg font-normal text-slate-400">liquid</span>
      </p>
      <p className="mt-1 text-slate-300">
        of <AmountUsdc value={required} rounding="ceil" className="font-medium text-white" /> required
      </p>

      <div
        className="relative mt-5 h-4 rounded-full bg-navy-800"
        role="meter"
        aria-label="Liquid USDC versus required reserve"
        aria-valuemin={0}
        aria-valuemax={Number(max) / 1e7}
        aria-valuenow={Number(liquid) / 1e7}
        aria-valuetext={`${formatUsdc(liquid)} liquid of ${formatUsdc(required, { rounding: "ceil" })} required`}
      >
        <div
          className={`h-full rounded-full ${met ? "bg-ladder-liquid" : "bg-ladder-short"}`}
          style={{ width: pct(liquid, max) }}
        />
        {/* required marker: a reference line, in text ink, named below */}
        <div
          className="absolute -top-1.5 -bottom-1.5 w-0.5 bg-slate-200"
          style={{ left: `calc(${pct(required, max)} - 1px)` }}
          aria-hidden
        />
      </div>
      <div className="relative mt-1 h-5 text-xs text-slate-300" aria-hidden>
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: pct(required, max) }}>
          ▲ required
        </span>
      </div>

      <p
        className={`mt-3 rounded-lg px-3 py-2 text-sm ${met ? "bg-covered/10 text-green-200" : "bg-short/10 text-red-200"}`}
      >
        {met ? (
          <>
            <span aria-hidden>✓ </span>Reserve met · surplus <AmountUsdc value={gap} />
          </>
        ) : (
          <>
            <span aria-hidden>✕ </span>Short by <AmountUsdc value={gap} rounding="ceil" />
            {deployed > 0n ? " · the keeper recalls from yield first" : " · deposit to cover"}
          </>
        )}
      </p>
      {s.requiredError && (
        <p className="mt-2 rounded-lg bg-risk/10 px-3 py-2 text-sm text-amber-200">
          <span aria-hidden>⚠ </span>Contract check failed: {s.requiredError}. Showing the engine estimate from the last
          known price.
        </p>
      )}

      <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-navy-800 pt-4 text-sm">
        <div>
          <dt className="text-slate-400">Window</dt>
          <dd className="text-white">{(BigInt(s.policy.horizonSecs) / DAY).toString()} days</dd>
        </div>
        <div>
          <dt className="text-slate-400">FX haircut</dt>
          <dd className="text-white">{formatBps(s.policy.haircutBps)}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Buffer</dt>
          <dd className="text-white">
            <AmountUsdc value={s.policy.buffer} />
          </dd>
        </div>
      </dl>
    </Card>
  );
}
