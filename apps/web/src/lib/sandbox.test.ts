// Sandbox checklist + demo rent (lib/sandbox.ts).
import { describe, expect, it } from "vitest";
import { applyBpsUp, requiredReserve, toUsdc, type State } from "@rentstar/engine";
import type { EventRow } from "./activity";
import { DAY, demoRentArgs, depositAmount, inverseBps, nextStep, SANDBOX_DEPOSIT, sandboxSteps, type StepInput } from "./sandbox";

const base: StepInput = {
  address: null, freighter: false, accountExists: false, usdc: null, funded: null,
  myVault: null, vault: null, keeper: "GKEEPER", paid: [],
};
const paidEvent = { id: "1", ledger: 1, at: "", txHash: "ab", name: "Paid", data: {} } as EventRow;

describe("sandboxSteps", () => {
  it("passkey: no XLM / trustline steps, starts at sign-in", () => {
    const s = sandboxSteps(base);
    expect(s.map((x) => x.key)).toEqual(["signin", "vault", "usdc", "deposit", "rent", "clock", "pay", "receipt"]);
    expect(nextStep(s)).toBe("signin");
  });
  it("freighter: test XLM, then trustline, before the vault", () => {
    const f = { ...base, address: "GME", freighter: true };
    expect(nextStep(sandboxSteps(f))).toBe("xlm");
    expect(nextStep(sandboxSteps({ ...f, accountExists: true }))).toBe("trustline");
    expect(nextStep(sandboxSteps({ ...f, accountExists: true, usdc: 0n }))).toBe("vault");
  });
  it("walks deposit -> rent -> clock -> pay on the owner's vault", () => {
    const at = { ...base, address: "CME", myVault: "CV", funded: "tx" };
    expect(nextStep(sandboxSteps({ ...at, vault: { totalAssets: 0n, obligations: 0, demoOperator: null } }))).toBe("deposit");
    expect(nextStep(sandboxSteps({ ...at, vault: { totalAssets: 5n, obligations: 0, demoOperator: null } }))).toBe("rent");
    expect(nextStep(sandboxSteps({ ...at, vault: { totalAssets: 5n, obligations: 1, demoOperator: null } }))).toBe("clock");
    expect(nextStep(sandboxSteps({ ...at, vault: { totalAssets: 5n, obligations: 1, demoOperator: "GKEEPER" } }))).toBe("pay");
    expect(nextStep(sandboxSteps({ ...at, vault: { totalAssets: 5n, obligations: 1, demoOperator: "GKEEPER" }, paid: [paidEvent] }))).toBeNull();
  });
  it("a later step never counts before an earlier one (no vault state = not on the vault yet)", () => {
    const s = sandboxSteps({ ...base, address: "CME", myVault: "CV", funded: "tx", paid: [] });
    expect(s.find((x) => x.key === "deposit")?.done).toBe(false);
    expect(s.find((x) => x.key === "pay")?.done).toBe(false);
  });
});

describe("demo rent", () => {
  it("1,500 CLP monthly × 3, first due in 4 days, reserve fits the 5 USDC deposit even after a +12% shock", () => {
    const now = 1_800_000_000n;
    const a = demoRentArgs(now, "GLANDLORD");
    expect(a).toMatchObject({ currency: "CLP", amount_local: 1_500n, local_decimals: 0, count: 3, first_due: now + 4n * DAY });
    // 2026-12-08 CLP price, same as lib/rentCalc.test.ts (14 decimals).
    const price = { price: 97_214_165_191n, decimals: 14, timestamp: now };
    const perPayment = toUsdc(1_500n, 0, price.price, price.decimals);
    const state: State = {
      now, liquid: SANDBOX_DEPOSIT, deployed: 0n, prices: { CLP: price },
      obligations: [{ id: 0, currency: "CLP", amountLocal: 1_500n, localDecimals: 0, firstDue: a.first_due, intervalSecs: a.interval_secs, count: 3, paidCount: 0, indexationBps: 0, createdAt: now, status: "Active" }],
      policy: { horizonSecs: 35n * DAY, haircutBps: 800, buffer: 0n, maxDeployBps: 9000, minHaircutBps: 500 },
    };
    const required = requiredReserve(state);
    expect(required).toBe(2n * applyBpsUp(perPayment, 800)); // two payments inside the window
    expect(required < SANDBOX_DEPOSIT).toBe(true);
    const shocked = requiredReserve({ ...state, prices: { CLP: { ...price, price: (price.price * 11_200n) / 10_000n } } });
    expect(shocked < SANDBOX_DEPOSIT).toBe(true);
    // Live CLP was ~11% above this price on 2026-12-13 (2,000 CLP -> 4.67 USDC reserve): 20% margin still fits.
    expect((shocked * 12n) / 10n < SANDBOX_DEPOSIT).toBe(true);
  });
  it("deposits 5 USDC, or the whole balance if lower", () => {
    expect(depositAmount(null)).toBe(SANDBOX_DEPOSIT);
    expect(depositAmount(30_000_000n)).toBe(30_000_000n);
    expect(depositAmount(200_000_000n)).toBe(SANDBOX_DEPOSIT);
  });
});

describe("inverseBps", () => {
  it("undoes a shock to within 0.01%", () => {
    expect(inverseBps(1200)).toBe(-1071);
    expect(inverseBps(-1000)).toBe(1111);
    for (const b of [1200, -1000, 500, 5000]) expect(Math.abs((1 + b / 1e4) * (1 + inverseBps(b) / 1e4) - 1)).toBeLessThan(1e-4);
  });
});
