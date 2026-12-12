import { AddressLink } from "@/components/TxLink";
import { Card } from "@/components/dashboard/Card";
import type { ObligationJson } from "@/lib/api";
import { formatDate, formatLocal } from "@/lib/format";

const STATUS: Record<string, string> = { Active: "● Active", Completed: "✓ Completed", Cancelled: "✕ Cancelled" };

/** Obligations stored in the vault (read-only list; cancel needs the payee's co-signature, Day 7+). */
export function ObligationList({ obligations }: { obligations: ObligationJson[] }) {
  return (
    <Card title="Obligations" aside={<span className="text-xs text-slate-400">{obligations.length} in this vault</span>}>
      {obligations.length === 0 ? (
        <p className="text-slate-400">None yet. Add the first one below.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="text-xs text-slate-400">
              <tr>
                <th className="py-1 pr-3 font-normal">#</th>
                <th className="py-1 pr-3 font-normal">Payee</th>
                <th className="py-1 pr-3 text-right font-normal">Amount</th>
                <th className="py-1 pr-3 font-normal">Schedule</th>
                <th className="py-1 pr-3 font-normal">Next due</th>
                <th className="py-1 pr-3 font-normal">Paid</th>
                <th className="py-1 pr-3 font-normal">Status</th>
                <th className="py-1 font-normal">Memo</th>
              </tr>
            </thead>
            <tbody>
              {obligations.map((o) => {
                const interval = BigInt(o.interval_secs);
                const next = o.paid_count < o.count ? BigInt(o.first_due) + interval * BigInt(o.paid_count) : null;
                return (
                  <tr key={o.id} className="border-t border-navy-800">
                    <td className="py-1.5 pr-3 tabular-nums">{o.id}</td>
                    <td className="py-1.5 pr-3">
                      <AddressLink address={o.payee} />
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{formatLocal(o.amount_local, o.local_decimals, o.currency)}</td>
                    <td className="py-1.5 pr-3">
                      {interval === 0n ? "one-time" : `every ${(interval / 86_400n).toString()} d × ${o.count}`}
                      {o.indexation_bps > 0 ? ` · +${o.indexation_bps / 100}%/yr` : ""}
                    </td>
                    <td className="py-1.5 pr-3">{next !== null && o.status === "Active" ? formatDate(next) : "—"}</td>
                    <td className="py-1.5 pr-3 tabular-nums">
                      {o.paid_count}/{o.count}
                    </td>
                    <td className="py-1.5 pr-3">{STATUS[o.status] ?? o.status}</td>
                    <td className="max-w-48 truncate py-1.5" title={o.memo}>
                      {o.memo || "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
