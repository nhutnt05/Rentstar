import { describe, expect, it } from "vitest";
import { DAY, nextDue, planOffset, PAY_WINDOW_MARGIN, type DueLike } from "./demo-logic";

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
