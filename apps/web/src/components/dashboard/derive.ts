// Derived UI data from /api/state + /api/activity (pure, tested).
import { contractYears, indexAmount } from "@rentstar/engine";
import type { EventRow } from "@/lib/activity";
import type { LadderRowJson, StateJson } from "@/lib/api";
import { toObligation } from "@/lib/engineState";

/** Paid occurrences (from Paid events) as timeline rows, oldest first; `last` most recent only. */
export function paidRows(events: EventRow[], s: StateJson, last = 3): LadderRowJson[] {
  const obligations = new Map(s.obligations.map((o) => [o.id, o]));
  const rows: LadderRowJson[] = [];
  for (const e of events) {
    if (e.name !== "Paid") continue;
    const d = e.data as { id: number; k: number; usdc: string; due: string; paid_at: string };
    const o = obligations.get(d.id);
    const due = BigInt(d.due);
    const local = o ? indexAmount(BigInt(o.amount_local), o.indexation_bps, contractYears(toObligation(o), due)) : 0n;
    rows.push({
      id: d.id, k: d.k, due: d.due, local: local.toString(), usdc: d.usdc, reserve: d.usdc, cumulative: "0",
      coveredBy: "paid", inHorizon: false, txHash: e.txHash, paidAt: d.paid_at,
    });
  }
  rows.sort((a, b) => (BigInt(a.due) < BigInt(b.due) ? -1 : BigInt(a.due) > BigInt(b.due) ? 1 : a.id - b.id));
  return rows.slice(-last);
}

export interface TopUp {
  /** USDC to deposit (stroops). */
  amount: bigint;
  /** Earliest payment it is needed for (unix s), if known. */
  due: bigint | null;
  /** Why: even recalling all yield is not enough, or the contract emitted TopUpRequired. */
  reason: "short-after-recall" | "contract-event";
}

const MONEY_IN = new Set(["Deposited", "Recalled", "Paid"]);

/**
 * TopUpRequired banner (docs/04 States):
 * 1. required > liquid + deployed: short even after recalling everything → deposit the gap.
 * 2. otherwise, the last vault event is (or follows) a TopUpRequired with nothing that added liquid
 *    since (deposit/recall/pay), and liquid is still below required: recall was not possible
 *    (e.g. paused pool) → deposit required − liquid.
 */
export function topUpNeeded(s: StateJson, events: EventRow[]): TopUp | null {
  const required = BigInt(s.required ?? s.requiredEngine);
  const liquid = BigInt(s.liquid);
  const deployed = BigInt(s.deployed);
  const firstDue = s.ladder.find((r) => r.inHorizon)?.due;
  const due = firstDue !== undefined ? BigInt(firstDue) : null;
  if (required > liquid + deployed) return { amount: required - liquid - deployed, due, reason: "short-after-recall" };
  if (liquid >= required) return null;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (MONEY_IN.has(e.name)) return null;
    if (e.name === "TopUpRequired") {
      const fd = BigInt((e.data as { first_due: string }).first_due);
      return { amount: required - liquid, due: fd > 0n ? fd : due, reason: "contract-event" };
    }
  }
  return null;
}
