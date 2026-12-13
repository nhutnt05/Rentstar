import { describe, expect, it } from "vitest";
import { deployBody, stroopsToTw } from "./tw";

describe("stroopsToTw", () => {
  it("keeps all 7 decimals (TW stores them back as stroops, docs/07 #5)", () => {
    expect(stroopsToTw(12_345_678n)).toBe(1.2345678);
    expect(stroopsToTw(1n)).toBe(0.0000001);
    expect(stroopsToTw(450_000_000n)).toBe(45);
    // round-trips to the same stroops for a typical rent
    const v = 467_891_234n;
    expect(BigInt(Math.round(stroopsToTw(v) * 1e7))).toBe(v);
  });
  it("rejects zero, negative and oversized amounts", () => {
    expect(() => stroopsToTw(0n)).toThrow();
    expect(() => stroopsToTw(-5n)).toThrow();
    expect(() => stroopsToTw(9_000_000_001n * 10_000_000n)).toThrow();
  });
});

describe("deployBody", () => {
  it("maps roles, one receiver for every milestone, no platform fee, USDC trustline", () => {
    const b = deployBody({
      engagementId: "e",
      title: "t",
      description: "d",
      milestones: [
        { description: "Security deposit", amount: 10_000_000n },
        { description: "Rent month 1", amount: 467_891_234n },
      ],
      receiver: "GLANDLORD",
      approver: "GTENANT",
      serviceProvider: "GLANDLORD",
      releaseSigner: "GTENANT",
      platformAddress: "GADMIN",
      disputeResolver: "GADMIN",
      signer: "GTENANT",
    });
    expect(b.platformFee).toBe(0);
    expect(b.signer).toBe("GTENANT");
    expect(b.roles).toEqual({
      approver: "GTENANT",
      serviceProvider: "GLANDLORD",
      platformAddress: "GADMIN",
      releaseSigner: "GTENANT",
      disputeResolver: "GADMIN",
    });
    expect(b.milestones).toEqual([
      { description: "Security deposit", amount: 1, receiver: "GLANDLORD" },
      { description: "Rent month 1", amount: 46.7891234, receiver: "GLANDLORD" },
    ]);
    expect(b.trustline).toEqual({ address: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", symbol: "USDC" });
  });
});
