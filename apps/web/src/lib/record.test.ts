import { describe, expect, it } from "vitest";
import { daysLate, isOnTime, sortRows, summarize, type ObligationTotals, type PaidRow } from "./record";

const DAY = 86_400n;
const row = (over: Partial<PaidRow>): PaidRow => ({
  txHash: "a".repeat(64),
  ledger: 100,
  closedAt: "2026-12-15T00:00:00Z",
  obligationId: 0,
  k: 0,
  usdc: 48_000_000n,
  due: 1000n * DAY,
  paidAt: 997n * DAY,
  ...over,
});
const ob = (over: Partial<ObligationTotals>): ObligationTotals => ({
  id: 0, memo: "rent", currency: "CLP", count: 6, paidCount: 0, status: "Active", ...over,
});

describe("rent record", () => {
  it("on time includes paying exactly on the due date; late days round up", () => {
    expect(isOnTime(row({ paidAt: 1000n * DAY }))).toBe(true);
    expect(daysLate(row({ paidAt: 1000n * DAY }))).toBe(0n);
    expect(daysLate(row({ paidAt: 1000n * DAY + 1n }))).toBe(1n);
    expect(daysLate(row({ paidAt: 1002n * DAY }))).toBe(2n);
  });

  it("sorts newest first", () => {
    const s = sortRows([row({ ledger: 1, k: 0 }), row({ ledger: 3, k: 2 }), row({ ledger: 2, k: 1 })]);
    expect(s.map((r) => r.k)).toEqual([2, 1, 0]);
  });

  it("summarizes: streak stops at the newest late payment; totals in bigint", () => {
    const rows = [
      row({ ledger: 1, k: 0 }),
      row({ ledger: 2, k: 1, paidAt: 1031n * DAY }), // late
      row({ ledger: 3, k: 2, due: 1060n * DAY, paidAt: 1058n * DAY }),
      row({ ledger: 4, k: 3, due: 1090n * DAY, paidAt: 1088n * DAY }),
    ];
    const s = summarize(rows, [ob({ paidCount: 5 }), ob({ id: 1, count: 2, paidCount: 2, status: "Completed" }), ob({ id: 2, count: 3, status: "Cancelled" })]);
    expect(s).toEqual({
      settledOnChain: 7,
      withDetails: 4,
      onTime: 3,
      late: 1,
      currentStreak: 2,
      totalUsdc: 192_000_000n,
      remaining: 1, // only active obligations count
    });
  });

  it("empty history", () => {
    expect(summarize([], [])).toMatchObject({ settledOnChain: 0, withDetails: 0, currentStreak: 0, totalUsdc: 0n, remaining: 0 });
  });
});
