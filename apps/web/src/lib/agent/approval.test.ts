import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { approvalMessage, checkApproval, MAX_AGE_MS, parseApproval } from "./approval";

const owner = Keypair.random();
const other = Keypair.random();
const VAULT = "CB7YUBDJ55ONBZTDZBCFTUFN4VNNEKCYSHC2H4WZ4MRCS3RHUHLLJZTW";
const NOW = Date.parse("2026-12-12T15:00:00.000Z");
const base = { vault: VAULT, proposal: "safe-0a1b2c3d", owner: owner.publicKey() };
const msg = (over: Partial<typeof base & { issued: string }> = {}) =>
  approvalMessage({ ...base, issued: new Date(NOW).toISOString(), ...over });
const sign = (m: string, kp = owner) => Buffer.from(kp.signMessage(m)).toString("base64");

describe("approval message", () => {
  it("round-trips", () => expect(parseApproval(msg())).toEqual({ ...base, issued: "2026-12-12T15:00:00.000Z" }));
  it("rejects other text", () => {
    expect(parseApproval("hello")).toBeNull();
    expect(parseApproval(msg().replace("proposal: ", "id: "))).toBeNull();
  });
});

describe("checkApproval (SEP-53 signature by the vault owner)", () => {
  it("accepts the owner's signature on this vault + proposal", () => {
    const m = msg();
    expect(checkApproval(m, sign(m), base, NOW + 1000)).toBeNull();
  });
  it("refuses another signer, even if the message names them as owner", () => {
    const m = msg({ owner: other.publicKey() });
    expect(checkApproval(m, sign(m, other), base, NOW)).toBe("only the vault owner can approve");
    const m2 = msg();
    expect(checkApproval(m2, sign(m2, other), base, NOW)).toBe("signature does not match the owner");
  });
  it("refuses a signature reused for another proposal or vault", () => {
    const m = msg({ proposal: "greedy-ffffffff" });
    expect(checkApproval(m, sign(m), base, NOW)).toBe("message is for another proposal");
    const m2 = msg({ vault: "COTHER" });
    expect(checkApproval(m2, sign(m2), base, NOW)).toBe("message is for another vault");
  });
  it("refuses a tampered message (signature over different text)", () => {
    const m = msg();
    expect(checkApproval(m.replace("15:00:00", "15:00:01"), sign(m), base, NOW)).toBe("signature does not match the owner");
  });
  it("expires after 5 minutes; refuses future times beyond skew", () => {
    const m = msg();
    expect(checkApproval(m, sign(m), base, NOW + MAX_AGE_MS + 1)).toMatch(/expired/);
    expect(checkApproval(m, sign(m), base, NOW - 2 * 60_000)).toMatch(/future/);
  });
  it("refuses malformed signatures", () => {
    const m = msg();
    expect(checkApproval(m, "not base64!", base, NOW)).toMatch(/64 bytes/);
    expect(checkApproval(m, Buffer.alloc(32).toString("base64"), base, NOW)).toMatch(/64 bytes/);
    expect(checkApproval(m, Buffer.alloc(64).toString("base64"), base, NOW)).toBe("signature does not match the owner");
  });
});
