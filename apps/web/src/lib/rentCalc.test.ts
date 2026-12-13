import { describe, expect, it } from "vitest";
import { applyBpsUp, toUsdc } from "@rentstar/engine";
import { rentCalc } from "./rentCalc";

// 2026-12-08 CLP price (docs/06): 45,000 CLP = 43.75 USDC, reserve 47.25 with the 8% haircut.
const price = { price: 97214165191n, decimals: 14, timestamp: 0n };

describe("rentCalc", () => {
  it("matches the seeded lease in docs/06", () => {
    const r = rentCalc({ currency: "CLP", amountLocal: 45_000n, localDecimals: 0, months: 6, price, now: 1_000_000n });
    expect(r.perMonth).toBe(toUsdc(45_000n, 0, price.price, 14));
    expect(r.keptLiquid).toBe(applyBpsUp(r.perMonth, 800)); // only the first payment is inside 35 days
    expect(r.wholeLease).toBe(r.perMonth * 6n);
    expect(r.perMonth > 437_000_000n && r.perMonth < 438_000_000n).toBe(true); // ≈ 43.75 USDC
  });
  it("rounds up in favour of the landlord", () => {
    const r = rentCalc({ currency: "CLP", amountLocal: 1n, localDecimals: 0, months: 1, price, now: 0n });
    expect(r.perMonth).toBe(9722n); // 0.00097214165191 USDC = 9721.4 stroops → 9722 (ceil)
  });
});
