import { describe, expect, it } from "vitest";
import { contractErrorCode, DAY, LADDER_BREACH, ladderProbeAmounts, ladderProbeResult, nextDue, planOffset, PAY_WINDOW_MARGIN, type DueLike } from "./demo-logic";

const NOW = 1_800_000_000n;
const ob = (p: Partial<DueLike> = {}): DueLike => ({
  status: { tag: "Active" }, first_due: NOW + 10n * DAY, interval_secs: 30n * DAY, count: 6, paid_count: 0, ...p,
});
const cur = (obligations: DueLike[], offset = 0n) => ({ offset, now: NOW, payLead: 3n * DAY, obligations });

describe("nextDue", () => {
  it("earliest unpaid occurrence of active obligations", () => {
    expect(nextDue([ob({ paid_count: 2 }), ob({ first_due: NOW + 20n * DAY })])).toBe(NOW + 20n * DAY);
    expect(nextDue([ob({ paid_count: 1 })])).toBe(NOW + 40n * DAY);
  });
  it("skips completed, cancelled and fully paid", () => {
    expect(nextDue([ob({ status: "Cancelled" }), ob({ status: { tag: "Completed" } }), ob({ paid_count: 6 })])).toBeNull();
  });
});

describe("planOffset", () => {
  it("+7 days adds to the current offset", () => {
    expect(planOffset({ days: 7 }, cur([], 100n))).toEqual({ offset: 100n + 7n * DAY, now: NOW + 7n * DAY, note: "+7 days" });
  });
  it("next due lands 60 s inside the pay window", () => {
    const p = planOffset({ to: "next-due" }, cur([ob()], 50n))!;
    expect(p.now).toBe(NOW + 10n * DAY - 3n * DAY + PAY_WINDOW_MARGIN);
    expect(p.offset).toBe(50n + (p.now - NOW));
  });
  it("nothing to do when already payable or nothing scheduled", () => {
    expect(planOffset({ to: "next-due" }, cur([ob({ first_due: NOW + DAY })]))).toBeNull();
    expect(planOffset({ to: "next-due" }, cur([]))).toBeNull();
  });
});

describe("ladder check", () => {
  const fmt = (v: bigint) => v.toString();
  it("reads the contract error code", () => {
    expect(contractErrorCode("HostError: Error(Contract, #3)\nmore")).toBe(LADDER_BREACH);
    expect(contractErrorCode("HostError: Error(Auth, InvalidAction)")).toBeNull();
    expect(contractErrorCode(null)).toBeNull();
  });
  it("amounts: all liquid and the excess, none when not positive", () => {
    expect(ladderProbeAmounts(100n, 40n)).toEqual({ all: 100n, excess: 60n });
    expect(ladderProbeAmounts(30n, 40n)).toEqual({ all: 30n, excess: null });
    expect(ladderProbeAmounts(0n, 0n)).toEqual({ all: null, excess: null });
  });
  it("breach on all, excess passes: ok, names both", () => {
    const r = ladderProbeResult({ liquid: 100n, reserve: 40n, allError: "Error(Contract, #3)", excessError: null }, fmt);
    expect(r.ok).toBe(true);
    expect(r.message).toContain("LadderBreach (#3)");
    expect(r.message).toContain("withdraw(60)");
  });
  it("breach with nothing free: ok", () => {
    expect(ladderProbeResult({ liquid: 30n, reserve: 40n, allError: "Error(Contract, #3)" }, fmt).ok).toBe(true);
  });
  it("another error is reported as a failure", () => {
    const r = ladderProbeResult({ liquid: 100n, reserve: 40n, allError: "Error(Contract, #8)" }, fmt);
    expect(r.ok).toBe(false);
  });
  it("excess failing too is a failure", () => {
    expect(ladderProbeResult({ liquid: 100n, reserve: 40n, allError: "Error(Contract, #3)", excessError: "Error(Contract, #3)" }, fmt).ok).toBe(false);
  });
  it("nothing reserved or nothing liquid: ok, says so", () => {
    expect(ladderProbeResult({ liquid: 100n, reserve: 0n, allError: null }, fmt).message).toContain("Nothing is reserved");
    expect(ladderProbeResult({ liquid: 0n, reserve: 0n }, fmt).message).toContain("no liquid USDC");
  });
});
