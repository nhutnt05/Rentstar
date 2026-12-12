import { describe, expect, it } from "vitest";
import type { EventRow } from "@/lib/activity";
import type { StateJson } from "@/lib/api";
import { paidRows, topUpNeeded } from "./derive";

const ob = {
  id: 0, payee: "G", currency: "CLP", amount_local: "45000", local_decimals: 0, first_due: "1000", interval_secs: "2592000",
  count: 6, paid_count: 2, indexation_bps: 0, created_at: "0", memo: "", status: "Active",
};
const state = (p: Partial<StateJson>): StateJson =>
  ({ liquid: "500", deployed: "0", required: "400", requiredEngine: "400", obligations: [ob], ladder: [{ id: 0, k: 2, due: "5000", inHorizon: true }], ...p }) as unknown as StateJson;
const ev = (name: string, data: Record<string, unknown> = {}, txHash = name): EventRow => ({ id: txHash, ledger: 1, at: "", txHash, name, data });
const paid = (k: number, due: string) => ev("Paid", { id: 0, k, usdc: "486080496", price: "1", due, paid_at: due }, `tx${k}`);

describe("paidRows", () => {
  it("one row per Paid event, by due, with local amount and tx hash", () => {
    const r = paidRows([ev("Deposited"), paid(1, "2000"), paid(0, "1000")], state({}));
    expect(r.map((x) => [x.k, x.coveredBy, x.txHash, x.local])).toEqual([[0, "paid", "tx0", "45000"], [1, "paid", "tx1", "45000"]]);
  });
  it("keeps only the most recent ones", () => {
    expect(paidRows([paid(0, "1000"), paid(1, "2000"), paid(2, "3000")], state({}), 2).map((x) => x.k)).toEqual([1, 2]);
  });
});

describe("topUpNeeded", () => {
  it("none when liquid covers the reserve", () => expect(topUpNeeded(state({}), [ev("TopUpRequired", { shortfall: "1", first_due: "0" })])).toBeNull());
  it("short even after recalling all yield", () => {
    expect(topUpNeeded(state({ liquid: "100", deployed: "50" }), [])).toEqual({ amount: 250n, due: 5000n, reason: "short-after-recall" });
  });
  it("recall would cover it: no banner unless the contract said TopUpRequired", () => {
    const s = state({ liquid: "100", deployed: "1000" });
    expect(topUpNeeded(s, [ev("Deposited")])).toBeNull();
    expect(topUpNeeded(s, [ev("Deposited"), ev("TopUpRequired", { shortfall: "300", first_due: "6000" })])).toEqual({
      amount: 300n, due: 6000n, reason: "contract-event",
    });
  });
  it("a later deposit/recall/pay clears the contract event", () => {
    const s = state({ liquid: "100", deployed: "1000" });
    expect(topUpNeeded(s, [ev("TopUpRequired", { shortfall: "300", first_due: "6000" }), ev("Recalled")])).toBeNull();
  });
});
