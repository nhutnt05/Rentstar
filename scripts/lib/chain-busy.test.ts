import { describe, expect, it } from "vitest";
import { isRpcBusy, retryBusy } from "./chain";

describe("RPC busy retry", () => {
  it("recognises the testnet RPC busy answer", () => {
    expect(isRpcBusy({ code: -32004, message: "preflight queue full; retry later" })).toBe(true);
    expect(isRpcBusy(new Error("preflight queue full; retry later"))).toBe(true);
    expect(isRpcBusy(new Error("HostError: Error(Contract, #3)"))).toBe(false);
  });
  it("retries while busy, then returns", async () => {
    let n = 0;
    const r = await retryBusy(async () => {
      if (++n < 2) throw { code: -32004, message: "preflight queue full; retry later" };
      return "ok";
    });
    expect(r).toBe("ok");
    expect(n).toBe(2);
  });
  it("does not retry other errors", async () => {
    let n = 0;
    await expect(retryBusy(async () => { n++; throw new Error("boom"); })).rejects.toThrow("boom");
    expect(n).toBe(1);
  });
});
