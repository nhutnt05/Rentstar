import { AmountUsdc } from "@/components/Amount";
import type { StateJson } from "@/lib/api";
import { formatBps, formatDate } from "@/lib/format";
import { Card } from "./Card";
import { STATUS_LABEL, stressStatus, type StressJson } from "./stressStatus";

/** Engine stress scenarios 1–4 on the live vault (GET /api/stress): required, shortfall, runway. */
export function StressTable({ stress, s }: { stress: StressJson; s: StateJson }) {
  const rec = stress.recommendedHaircutBps;
  const cur = stress.currentHaircutBps;
  return (
    <Card
      title="Stress test"
      aside={<span className="text-xs text-slate-400">engine, today&apos;s prices · today: runway {s.runway.days} d</span>}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-300">
          <thead className="text-xs text-slate-400">
            <tr>
              <th className="py-1 pr-3 font-normal">Scenario</th>
              <th className="py-1 pr-3 text-right font-normal">Required reserve</th>
              <th className="py-1 pr-3 text-right font-normal">Top-up needed</th>
              <th className="py-1 pr-3 text-right font-normal">Runway</th>
              <th className="py-1 font-normal">Status</th>
            </tr>
          </thead>
          <tbody>
            {stress.scenarios.map((r) => {
              const st = STATUS_LABEL[stressStatus(r, s.liquid)];
              return (
                <tr key={r.scenario} className="border-t border-navy-800">
                  <td className="py-2 pr-3">
                    <span className="text-slate-400">{r.scenario}.</span> {r.name}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    <AmountUsdc value={r.requiredReserve} rounding="ceil" />
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {BigInt(r.shortfall) > 0n ? <AmountUsdc value={r.shortfall} rounding="ceil" className="text-white" /> : "—"}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums" title={r.firstShortDue ? `first short payment ${formatDate(r.firstShortDue)}` : undefined}>
                    {r.runwayDays} d
                  </td>
                  <td className="py-2">
                    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${st.cls}`}>
                      <span aria-hidden>{st.icon}</span>
                      {st.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-slate-300">
        Recommended FX haircut: <b className="text-white">{formatBps(rec)}</b> (current {formatBps(cur)})
        {rec > cur ? " — raise it to keep the reserve covered under these scenarios." : " — the current haircut is enough."}
      </p>
    </Card>
  );
}
