import { describe, expect, it } from "vitest";
import { toTxError } from "./tx";

// Messages as the SDK threw them on testnet (simulate only), 2026-12-12.
const sim = (n: number) => new Error(`Transaction simulation failed: "HostError: Error(Contract, #${n})"`);

describe("toTxError", () => {
  it("withdraw over the reserve -> LadderBreach, refused in simulation", () => {
    const e = toTxError(sim(3), "withdraw");
    expect(e.contractError).toBe("LadderBreach");
    expect(e.code).toBe(3);
    expect(e.simulated).toBe(true);
    expect(e.message).toMatch(/reserve/);
  });
  it("withdraw over liquid -> the token's #10, not the vault's ExposureLimit", () => {
    const e = toTxError(sim(10), "withdraw");
    expect(e.contractError).toBeNull();
    expect(e.message).toMatch(/USDC token refused/);
  });
  it("deposit with too little USDC -> token error with a balance hint", () => {
    expect(toTxError(sim(10), "deposit").message).toMatch(/balance/);
  });
  it("add obligation errors use the vault table", () => {
    expect(toTxError(sim(16), "addObligation").contractError).toBe("InvalidObligation");
    expect(toTxError(sim(5), "addObligation").contractError).toBe("StalePrice");
    expect(toTxError(sim(22), "deposit").contractError).toBe("InvalidAmount");
  });
  it("wallet rejection and other errors", () => {
    const r = toTxError(new Error("User declined access"), "deposit");
    expect(r.rejected).toBe(true);
    const o = toTxError(new Error("network down\nstack"), "deposit");
    expect(o.message).toBe("network down");
    expect(o.rejected).toBe(false);
  });
});
