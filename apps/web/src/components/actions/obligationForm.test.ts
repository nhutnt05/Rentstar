import { describe, expect, it } from "vitest";
import { requiredReserve, toUsdc, type State } from "@rentstar/engine";
import { checkForm, dateToUnix, MONTH_SECS, preview, unixToDate, type FormInput } from "./obligationForm";

const VAULT = "CCVKCPMAI37PNBZOZNG3U5B2BE4DRIQWHWA276UJNFVR3UVEPSL3BZ5B";
const LANDLORD = "GANCLJCIMOVYQIH5KUKZ3XMGALBBDLMI276AD7X5JMLMUJIS6SVWHCM7";
const NOW = dateToUnix("2026-12-12")!;
const ok: FormInput = {
  payee: LANDLORD, currency: "CLP", amount: "45000", firstDue: "2026-12-22", schedule: "monthly", count: "6", indexation: "", memo: "Rent Dec–May",
};
const ctx = { vault: VAULT, now: NOW };
const CLP = { price: 96_479_022_300n, decimals: 14, timestamp: NOW };

describe("checkForm", () => {
  it("builds contract args (CLP 0 decimals, 30-day interval, 00:00 UTC)", () => {
    const r = checkForm(ok, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.args).toEqual({
      payee: LANDLORD, currency: "CLP", amount_local: 45_000n, local_decimals: 0, first_due: NOW + 10n * 86_400n,
      interval_secs: MONTH_SECS, count: 6, indexation_bps: 0, memo: "Rent Dec–May",
    });
  });
  it("one-time = count 1, interval 0; TRY has 2 decimals; indexation % -> bps", () => {
    const r = checkForm({ ...ok, currency: "TRY", amount: "25000.50", schedule: "once", count: "9", indexation: "31.13" }, ctx);
    expect(r.ok && r.args).toMatchObject({ amount_local: 2_500_050n, local_decimals: 2, interval_secs: 0n, count: 1, indexation_bps: 3113 });
  });
  it("reports every invalid field", () => {
    const r = checkForm(
      { payee: VAULT, currency: "CLP", amount: "45000.5", firstDue: "2026-12-01", schedule: "monthly", count: "37", indexation: "100.01", memo: "x".repeat(65) },
      ctx,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(["amount", "count", "firstDue", "indexation", "memo", "payee"]);
  });
  it("rejects a non-address payee and counts memo bytes, not characters", () => {
    const r = checkForm({ ...ok, payee: "landlord", memo: "é".repeat(33) }, ctx);
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["memo", "payee"]);
  });
  it("first due today (vault clock) is allowed", () => expect(checkForm({ ...ok, firstDue: unixToDate(NOW) }, ctx).ok).toBe(true));
});

describe("preview", () => {
  const state: State = {
    now: NOW, liquid: 470_000_000n, deployed: 1_330_000_000n, obligations: [], prices: {},
    policy: { horizonSecs: 35n * 86_400n, haircutBps: 800, buffer: 0n, maxDeployBps: 9000 },
  };
  it("uses engine toUsdc (ceil) and adds the in-window payment to the required reserve", () => {
    const r = checkForm(ok, ctx);
    if (!r.ok) throw new Error("form");
    const p = preview(r.args, state, CLP);
    const usdc = toUsdc(45_000n, 0, CLP.price, 14);
    expect(p.firstUsdc).toBe(usdc);
    expect(p.totalUsdc).toBe(usdc * 6n);
    expect(p.requiredBefore).toBe(0n);
    // only the first payment (+10 d) is inside the 35-day window
    expect(p.requiredAfter).toBe(p.firstReserve);
    expect(p.requiredAfter).toBe(requiredReserve({ ...state, obligations: [{ id: 0, currency: "CLP", amountLocal: 45_000n, localDecimals: 0, firstDue: NOW + 864_000n, intervalSecs: MONTH_SECS, count: 6, paidCount: 0, indexationBps: 0, createdAt: NOW }], prices: { CLP } }));
    expect(p.shortfall).toBe(p.requiredAfter > state.liquid ? p.requiredAfter - state.liquid : 0n);
  });
});
