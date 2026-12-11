// Same scenarios and hand-computed numbers as contracts/vault/src/test.rs.
import { describe, expect, it } from "vitest";
import { DAY, EngineError, occurrences, requiredReserve, YEAR, type Obligation, type State } from "./index.js";

const NOW = 1_700_000_000n;
const USDC = 10_000_000n;
const CLP = { price: 100_000_000_000n, decimals: 14, timestamp: NOW }; // 0.001 USD per CLP
const RESERVE_45K = 486_000_000n; // 45,000 CLP = 45 USDC, x1.08 haircut

let nextId = 0;
function ob(amount: bigint, firstDue: bigint, interval: bigint, count: number, extra: Partial<Obligation> = {}): Obligation {
  return {
    id: nextId++, currency: "CLP", amountLocal: amount, localDecimals: 0, firstDue, intervalSecs: interval,
    count, paidCount: 0, indexationBps: 0, createdAt: NOW, ...extra,
  };
}

function state(obligations: Obligation[], over: Partial<State> = {}): State {
  return {
    now: NOW, liquid: 0n, deployed: 0n, obligations, prices: { CLP },
    policy: { horizonSecs: 35n * DAY, haircutBps: 800, buffer: 0n, maxDeployBps: 9000 }, ...over,
  };
}

describe("requiredReserve", () => {
  it("two obligations with overlapping recurrences", () => {
    // A: 45,000 CLP monthly from +10d -> due 10 (40 is outside H=35) => 1 x 48.6
    // B: 10,000 CLP weekly from +3d -> due 3,10,17,24,31 => 5 x 10.8
    const s = state([ob(45_000n, NOW + 10n * DAY, 30n * DAY, 6), ob(10_000n, NOW + 3n * DAY, 7n * DAY, 10)]);
    expect(requiredReserve(s)).toBe(RESERVE_45K + 5n * 108_000_000n);
  });

  it("includes overdue occurrences", () => {
    // now = +40d, window to +75d: dues 1 (overdue), 31 (overdue), 61 => 3 x 48.6
    const s = state([ob(45_000n, NOW + DAY, 30n * DAY, 6)], { now: NOW + 40n * DAY });
    expect(requiredReserve(s)).toBe(3n * RESERVE_45K);
  });

  it("adds the buffer and follows the price", () => {
    const o = ob(45_000n, NOW + 10n * DAY, 30n * DAY, 6);
    const policy = { horizonSecs: 35n * DAY, haircutBps: 800, buffer: 5n * USDC, maxDeployBps: 9000 };
    expect(requiredReserve(state([o], { policy }))).toBe(5n * USDC + RESERVE_45K);
    // +12% shock: 45 -> 50.4 USDC, x1.08 = 54.432
    const shocked = { CLP: { ...CLP, price: 112_000_000_000n } };
    expect(requiredReserve(state([o], { policy, prices: shocked }))).toBe(5n * USDC + 544_320_000n);
  });

  it("indexes per contract year", () => {
    // yearly: year 0 45 USDC; year 1 ceil(45,000 x 1.3113) = 59,009 CLP -> 59.009 USDC; x1.08 each
    const o = ob(45_000n, NOW + DAY, YEAR, 2, { indexationBps: 3113 });
    expect(requiredReserve(state([o], { now: NOW + YEAR }))).toBe(RESERVE_45K + 637_297_200n);
  });

  it("skips paid, completed and cancelled", () => {
    const paid = ob(45_000n, NOW + DAY, 30n * DAY, 6, { paidCount: 1 }); // next due +31d
    const done = ob(45_000n, NOW + DAY, 30n * DAY, 1, { paidCount: 1, status: "Completed" });
    const cancelled = ob(45_000n, NOW + DAY, 30n * DAY, 6, { status: "Cancelled" });
    expect(requiredReserve(state([paid, done, cancelled]))).toBe(RESERVE_45K);
  });

  it("needs a price only for obligations with something due", () => {
    const far = ob(45_000n, NOW + 100n * DAY, 30n * DAY, 6, { currency: "TRY" });
    expect(requiredReserve(state([far]))).toBe(0n);
    const near = ob(45_000n, NOW + 10n * DAY, 30n * DAY, 6, { currency: "TRY" });
    expect(() => requiredReserve(state([near]))).toThrow(new EngineError("PriceUnavailable"));
  });
});

describe("occurrences", () => {
  it("returns unpaid occurrences in [from, to]", () => {
    const o = ob(45_000n, NOW + 10n * DAY, 30n * DAY, 6, { paidCount: 1 });
    const r = occurrences(o, NOW + 41n * DAY, NOW + 100n * DAY, CLP);
    expect(r.map((x) => [x.k, x.due - NOW])).toEqual([[2, 70n * DAY], [3, 100n * DAY]]);
    expect(r[0]?.usdc).toBe(45n * USDC);
  });
});
