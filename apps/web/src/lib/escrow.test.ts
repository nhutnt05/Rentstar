import { describe, expect, it } from "vitest";
import { indexAmount, toUsdc } from "@rentstar/engine";
import type { ObligationJson } from "./api";
import { escrowMilestones, monthRows, nextSteps, termsKey, type EscrowJson, type EscrowTerms } from "./escrow";

const DAY = 86_400n;
// CLP has 14-decimal Reflector prices: 0.00097214165191 USD per CLP (≈1,029 CLP/USD, docs/07 #3).
const price = { price: 97_214_165_191n, decimals: 14, timestamp: 0n };
const terms: EscrowTerms = {
  currency: "CLP", amount_local: 45_000n, local_decimals: 0, first_due: 1_800_000_000n, interval_secs: 30n * DAY, count: 6, indexation_bps: 0,
};

describe("escrowMilestones", () => {
  it("milestone 0 = deposit, then one per payment at the engine's (ceil) USDC", () => {
    const m = escrowMilestones(terms, price, 500_000_000n);
    expect(m).toHaveLength(7);
    expect(m[0]).toEqual({ description: "Security deposit", amount: 500_000_000n });
    const each = toUsdc(45_000n, 0, price.price, price.decimals);
    expect(m.slice(1).map((x) => x.amount)).toEqual(Array(6).fill(each));
    expect(m[1]!.description).toBe("Rent month 1");
    expect(m[6]!.description).toBe("Rent month 6");
  });

  it("applies yearly indexation like the contract (30-day months: payment 14 is the first in year 2)", () => {
    const m = escrowMilestones({ ...terms, count: 14, indexation_bps: 3113 }, price, 1n);
    expect(m[13]!.amount).toBe(m[1]!.amount); // payment 13 = day 360, still year 1
    expect(m[14]!.amount).toBe(toUsdc(indexAmount(45_000n, 3113, 1), 0, price.price, price.decimals));
    expect(m[14]!.amount).toBeGreaterThan(m[13]!.amount);
  });

  it("one-time payment is labelled Rent; deposit must be > 0", () => {
    expect(escrowMilestones({ ...terms, count: 1, interval_secs: 0n }, price, 1n)[1]!.description).toBe("Rent");
    expect(() => escrowMilestones(terms, price, 0n)).toThrow();
  });

  it("termsKey changes with any term the milestones depend on", () => {
    expect(termsKey(terms)).toBe(termsKey({ ...terms }));
    expect(termsKey(terms)).not.toBe(termsKey({ ...terms, count: 5 }));
    expect(termsKey(terms)).not.toBe(termsKey({ ...terms, amount_local: 45_001n }));
  });
});

const ob = (paid: number): ObligationJson => ({
  id: 3, payee: "CESCROW", currency: "CLP", amount_local: "45000", local_decimals: 0, first_due: "1800000000", interval_secs: String(30n * DAY),
  count: 3, paid_count: paid, indexation_bps: 0, created_at: "0", memo: "", status: "Active",
});
const ms = (approved: boolean, released: boolean) => ({ description: "x", amount: "437463744", receiver: "GL", status: "pending", approved, released, disputed: false });
const escrow = (flags: [boolean, boolean][]): EscrowJson => ({
  contractId: "CESCROW", engagementId: "e", approver: "GT", releaseSigner: "GT", receiver: "GL", balance: "0",
  milestones: [ms(false, false), ...flags.map(([a, r]) => ms(a, r))],
});

describe("monthRows / nextSteps", () => {
  it("funded from the vault's paid_count, approved/released from the milestone flags (index k+1)", () => {
    const rows = monthRows(ob(2), escrow([[true, true], [false, false], [false, false]]));
    expect(rows.map((r) => r.state)).toEqual(["released", "funded", "scheduled"]);
    expect(rows.map((r) => r.milestone)).toEqual([1, 2, 3]);
    expect(rows[1]!.due).toBe(1_800_000_000n + 30n * DAY);
    expect(rows[0]!.amount).toBe(437_463_744n);
  });

  it("approve then release for a funded month; release only once approved; nothing before funding or after release", () => {
    const [released, funded, scheduled] = monthRows(ob(2), escrow([[true, true], [false, false], [false, false]]));
    expect(nextSteps(released!)).toEqual([]);
    expect(nextSteps(funded!)).toEqual(["approve", "release"]);
    expect(nextSteps(scheduled!)).toEqual([]);
    const [approved] = monthRows(ob(1), escrow([[true, false], [false, false], [false, false]]));
    expect(approved!.state).toBe("approved");
    expect(nextSteps(approved!)).toEqual(["release"]);
  });

  it("stops at the escrow's milestone count if the obligation has more payments", () => {
    expect(monthRows(ob(0), escrow([[false, false]]))).toHaveLength(1);
  });
});
