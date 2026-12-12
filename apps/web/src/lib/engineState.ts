// /api/state JSON (decimal strings) -> @rentstar/engine State (bigint), so the browser can run the
// same integer engine for previews (e.g. required reserve after adding an obligation).
import type { Obligation, PriceInfo, State } from "@rentstar/engine";
import type { ObligationJson, PriceJson, StateJson } from "./api";

export const toPrice = (p: PriceJson): PriceInfo => ({ price: BigInt(p.price), decimals: p.decimals, timestamp: BigInt(p.timestamp) });

export const toObligation = (o: ObligationJson): Obligation => ({
  id: o.id,
  currency: o.currency,
  amountLocal: BigInt(o.amount_local),
  localDecimals: o.local_decimals,
  firstDue: BigInt(o.first_due),
  intervalSecs: BigInt(o.interval_secs),
  count: o.count,
  paidCount: o.paid_count,
  indexationBps: o.indexation_bps,
  createdAt: BigInt(o.created_at),
  status: o.status as Obligation["status"],
});

export function toEngineState(s: StateJson): State {
  return {
    now: BigInt(s.now),
    liquid: BigInt(s.liquid),
    deployed: BigInt(s.deployed),
    obligations: s.obligations.map(toObligation),
    prices: Object.fromEntries(Object.entries(s.prices).map(([c, p]) => [c, toPrice(p)])),
    policy: {
      horizonSecs: BigInt(s.policy.horizonSecs),
      haircutBps: s.policy.haircutBps,
      buffer: BigInt(s.policy.buffer),
      maxDeployBps: s.policy.maxDeployBps,
      minHaircutBps: s.policy.minHaircutBps,
    },
  };
}
