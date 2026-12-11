import { describe, expect, it } from "vitest";
import { classifyError, isPayable, nextDue, withRetry, type ObligationLike } from "./keeper-logic.js";

const DAY = 86_400n;
const ob = (over: Partial<ObligationLike> = {}): ObligationLike => ({
  id: 0, first_due: 1000n * DAY, interval_secs: 30n * DAY, count: 6, paid_count: 0, status: { tag: "Active" }, ...over,
});

describe("due check", () => {
  it("next due follows paid_count", () => {
    expect(nextDue(ob({ paid_count: 2 }))).toBe(1060n * DAY);
  });
  it("none when completed, cancelled or all paid", () => {
    expect(nextDue(ob({ status: { tag: "Cancelled" } }))).toBeNull();
    expect(nextDue(ob({ status: "Completed" }))).toBeNull();
    expect(nextDue(ob({ paid_count: 6 }))).toBeNull();
  });
  it("payable exactly from due − pay_lead", () => {
    const lead = 3n * DAY;
    expect(isPayable(ob(), 997n * DAY - 1n, lead)).toBe(false);
    expect(isPayable(ob(), 997n * DAY, lead)).toBe(true);
    expect(isPayable(ob(), 2000n * DAY, lead)).toBe(true); // overdue
  });
});

describe("classifyError", () => {
  it("NotDue / AlreadyCompleted are no-ops", () => {
    expect(classifyError("HostError: Error(Contract, #12)")).toEqual({ kind: "noop", code: 12 });
    expect(classifyError("... Error(Contract, #13) ...")).toEqual({ kind: "noop", code: 13 });
  });
  it("other contract errors are final", () => {
    expect(classifyError("Error(Contract, #14)")).toEqual({ kind: "contract", code: 14 });
  });
  it("anything else is transient", () => {
    expect(classifyError("fetch failed")).toEqual({ kind: "transient" });
  });
});

describe("withRetry", () => {
  const noWait = async () => {};
  it("retries transient errors with exponential backoff, max 3 attempts", async () => {
    const waits: number[] = [];
    let calls = 0;
    await expect(
      withRetry(async () => { calls++; throw new Error("ECONNRESET"); }, { baseMs: 100, wait: async (ms) => { waits.push(ms); } }),
    ).rejects.toThrow("ECONNRESET");
    expect(calls).toBe(3);
    expect(waits).toEqual([100, 200]);
  });
  it("returns once a retry succeeds", async () => {
    let calls = 0;
    const r = await withRetry(async () => { if (++calls < 2) throw new Error("timeout"); return "ok"; }, { wait: noWait });
    expect([r, calls]).toEqual(["ok", 2]);
  });
  it("does not retry contract errors", async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls++; throw new Error("Error(Contract, #14)"); }, { wait: noWait })).rejects.toThrow();
    expect(calls).toBe(1);
  });
});
