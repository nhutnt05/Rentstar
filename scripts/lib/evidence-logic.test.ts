import { describe, expect, it } from "vitest";
import { agentEvidence, keeperEvidence, smokeEvidence } from "./evidence-logic";

const h = (c: string) => c.repeat(64);

describe("agentEvidence", () => {
  it("keeps on-chain reverts and successes, drops off-chain failures and junk", () => {
    const text = [
      JSON.stringify({ ts: "2026-12-12T01:00:00Z", vault: "CA", kind: "greedy", status: "reverted", onChain: true, errorName: "LadderBreach", hash: h("a") }),
      JSON.stringify({ ts: "2026-12-12T02:00:00Z", vault: "CA", kind: "safe", status: "success", hash: h("b") }),
      JSON.stringify({ ts: "2026-12-12T03:00:00Z", vault: "CA", kind: "greedy", status: "reverted", onChain: false, hash: h("c") }),
      JSON.stringify({ ts: "2026-12-12T04:00:00Z", vault: "CA", kind: "greedy", status: "reverted", onChain: true, hash: "nothex" }),
      "{torn",
    ].join("\n");
    const rows = agentEvidence(text);
    expect(rows.map((r) => r.hash)).toEqual([h("b"), h("a")]); // newest first
    expect(rows[1]).toMatchObject({ kind: "greedy", status: "reverted", errorName: "LadderBreach" });
  });
});

describe("keeperEvidence", () => {
  it("keeps ok pays and rebalances with a hash, capped per action, newest first", () => {
    const line = (ts: string, action: string, c: string, result = "ok") => JSON.stringify({ ts, action, vault: "CV", txHash: h(c), result });
    const text = [
      line("2026-12-11T01:00:00Z", "pay", "1"),
      line("2026-12-11T02:00:00Z", "pay", "2"),
      line("2026-12-11T03:00:00Z", "pay", "3"),
      line("2026-12-11T04:00:00Z", "rebalance", "4"),
      line("2026-12-11T05:00:00Z", "pay", "5", "error"),
      JSON.stringify({ ts: "2026-12-11T06:00:00Z", action: "rebalance", txHash: null, result: "skipped" }),
    ].join("\n");
    const rows = keeperEvidence(text, 2);
    expect(rows.map((r) => [r.action, r.hash[0]])).toEqual([
      ["rebalance", "4"],
      ["pay", "3"],
      ["pay", "2"],
    ]);
  });
});

describe("smokeEvidence", () => {
  it("parses a summary and rejects malformed ones", () => {
    const ok = { ts: "2026-12-15T00:00:00Z", vault: "CV", passed: 29, total: 29, functions: 60, secs: 198, steps: [] };
    expect(smokeEvidence(JSON.stringify(ok))).toEqual({ ts: ok.ts, vault: "CV", passed: 29, total: 29, functions: 60, secs: 198 });
    expect(smokeEvidence(JSON.stringify({ ...ok, passed: "29" }))).toBeNull();
    expect(smokeEvidence("{")).toBeNull();
    expect(smokeEvidence(null)).toBeNull();
  });
});
