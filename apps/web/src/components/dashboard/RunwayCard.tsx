import { AmountUsdc } from "@/components/Amount";
import type { StateJson } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { Card } from "./Card";

/** Whole months shown in the headline (30-day months; runway days come from the engine). */
export const runwayMonths = (days: number): number => Math.floor(days / 30);

export function RunwayCard({ s }: { s: StateJson }) {
  const { days, firstShortDue } = s.runway;
  const months = runwayMonths(days);
  const scheduled = s.ladder.length;
  const covered = s.ladder.filter((r) => r.coveredBy !== "short").length;

  return (
    <Card title="Runway">
      {scheduled === 0 ? (
        <p className="text-lg text-slate-300">No rent scheduled yet. Add an obligation to see your runway.</p>
      ) : (
        <>
          <p className="text-slate-300">Your rent is covered for</p>
          <p className="mt-1 font-display text-6xl font-semibold tracking-tight text-white">
            {months < 1 ? "less than a month" : `${months} month${months === 1 ? "" : "s"}`}
          </p>
          <p className="mt-2 text-sm text-slate-400">
            {days} days · {covered} of {scheduled} upcoming payments covered at today&apos;s rate
          </p>
          {firstShortDue ? (
            <p className="mt-3 rounded-lg bg-short/10 px-3 py-2 text-sm text-red-200">
              <span aria-hidden>✕ </span>First payment not covered: <b>{formatDate(firstShortDue)}</b>. Deposit before then.
            </p>
          ) : (
            <p className="mt-3 rounded-lg bg-covered/10 px-3 py-2 text-sm text-green-200">
              <span aria-hidden>✓ </span>Every scheduled payment is covered.
            </p>
          )}
        </>
      )}
      <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-navy-800 pt-4 text-sm">
        <Stat label="Total assets" value={s.totalAssets} />
        <Stat label="Liquid" value={s.liquid} />
        <Stat label="In yield" value={s.deployed} />
      </dl>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-400">{label}</dt>
      <dd className="mt-0.5 font-medium text-white">
        <AmountUsdc value={value} />
      </dd>
    </div>
  );
}
