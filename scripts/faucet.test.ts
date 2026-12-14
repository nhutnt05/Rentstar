// Faucet refill plan (scripts/faucet.ts refillPlan).
import { describe, expect, it } from "vitest";
import { refillPlan } from "./faucet";

describe("refillPlan", () => {
  it("takes from the landlord first, then admin, only up to the target", () => {
    expect(refillPlan(25n, 0n, [{ role: "landlord", spare: 20n }, { role: "admin", spare: 10n }])).toEqual([
      { role: "landlord", amount: 20n },
      { role: "admin", amount: 5n },
    ]);
  });
  it("does nothing when the relayer already holds the target", () => {
    expect(refillPlan(25n, 30n, [{ role: "landlord", spare: 20n }])).toEqual([]);
  });
  it("skips empty sources and gives what there is", () => {
    expect(refillPlan(25n, 5n, [{ role: "landlord", spare: 0n }, { role: "admin", spare: 3n }])).toEqual([{ role: "admin", amount: 3n }]);
  });
});
