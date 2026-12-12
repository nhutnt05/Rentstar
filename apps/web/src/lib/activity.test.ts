import { describe, expect, it } from "vitest";
import { cursorLedger, keeperEntries, mergeActivity, type EventRow } from "./activity";

describe("cursorLedger", () => {
  it("reads the ledger from a testnet cursor", () => {
    // seen on testnet: a page scanned from startLedger 6091404 ended at +10,000 ledgers
    expect(cursorLedger("0026205334934650879-4294967295")).toBe(6101404);
    // a page that reached the tip: the response's latestLedger was 6212239
    expect(cursorLedger("0026681367634903039-4294967295")).toBe(6212239);
  });
  it("null for other formats", () => expect(cursorLedger("abc")).toBeNull());
});

const V = "CVAULT";
const log = [
  { ts: "2026-12-12T10:00:00Z", action: "pay", id: 0, txHash: "old", result: "ok" }, // before deploy, untagged
  { ts: "2026-12-12T11:00:00Z", action: "pay", id: 0, txHash: "aa", result: "ok" }, // after deploy, untagged
  { ts: "2026-12-12T11:01:00Z", vault: V, action: "rebalance", txHash: null, result: "skipped: StalePrice" },
  { ts: "2026-12-12T11:02:00Z", vault: "COTHER", action: "pay", id: 1, txHash: "bb", result: "ok" },
].map((x) => JSON.stringify(x)).join("\n") + "\nnot json\n";

describe("keeperEntries", () => {
  it("keeps this vault's lines and untagged lines after the deployment", () => {
    const e = keeperEntries(log, V, "2026-12-12T10:30:00Z");
    expect(e.map((x) => x.txHash)).toEqual(["aa", null]);
  });
});

describe("mergeActivity", () => {
  it("tags keeper txs, keeps only tx-less keeper attempts", () => {
    const ev = (txHash: string): EventRow => ({ id: txHash, ledger: 1, at: "", txHash, name: "Paid", data: {} });
    const a = mergeActivity(V, [ev("aa"), ev("cc")], keeperEntries(log, V, "2026-12-12T10:30:00Z"));
    expect(a.events.map((e) => e.by)).toEqual(["keeper", undefined]);
    expect(a.keeper).toHaveLength(1);
    expect(a.keeper[0]!.result).toMatch(/StalePrice/);
  });
});
