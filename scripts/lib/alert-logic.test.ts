import { describe, expect, it } from "vitest";
import { alertDecision, alertText, sendTelegram, topUpCents } from "./alert-logic";

const V = "CDQPOEFTIAF6P4S7LUSR4R5GKNRHJIKI54NCXG4JWBG4V73ZSDNKACJF";

describe("alertDecision", () => {
  it("alerts on the first shortfall, stays quiet within the repeat window, repeats after it", () => {
    const a = alertDecision({}, V, true, 1_000, 60);
    expect(a.send).toBe(true);
    const b = alertDecision(a.next, V, true, 30_000, 60);
    expect(b.send).toBe(false);
    const c = alertDecision(b.next, V, true, 61_000, 60);
    expect(c.send).toBe(true);
  });

  it("resets when covered, so the next shortfall alerts at once", () => {
    const a = alertDecision({}, V, true, 1_000, 3600);
    const ok = alertDecision(a.next, V, false, 2_000, 3600);
    expect(ok.send).toBe(false);
    expect(ok.next[V]!.short).toBe(false);
    expect(alertDecision(ok.next, V, true, 3_000, 3600).send).toBe(true);
  });

  it("does nothing for a covered vault never alerted", () => {
    const r = alertDecision({}, V, false, 1_000);
    expect(r).toEqual({ send: false, next: {} });
  });
});

describe("topUpCents", () => {
  it("rounds up to a whole cent, in favour of the payee", () => {
    expect(topUpCents(1n)).toBe(100_000n);
    expect(topUpCents(100_000n)).toBe(100_000n);
    expect(topUpCents(100_001n)).toBe(200_000n);
    expect(topUpCents(0n)).toBe(0n);
    expect(topUpCents(-5n)).toBe(0n);
  });
});

describe("alertText", () => {
  it("states the rounded-up top-up, the next due date and the deposit link", () => {
    const t = alertText({ vault: V, liquid: 10_000_000n, required: 22_345_678n, nextDueSecs: 1798126533n, appUrl: "https://x.test/" });
    expect(t).toContain("Deposit at least 1.24 USDC");
    expect(t).toContain("Next rent due: Dec 24, 2026.");
    expect(t).toContain(`https://x.test/app/deposit?vault=${V}`);
    expect(t).toContain("CDQPOE…NKACJF");
  });
});

describe("sendTelegram", () => {
  it("posts JSON to sendMessage and throws Telegram's description when ok is false", async () => {
    const calls: { url: string; body: string }[] = [];
    const okFetch = async (url: string, init: { body: string }) => {
      calls.push({ url, body: init.body });
      return { json: async () => ({ ok: true, result: {} }) };
    };
    await sendTelegram("123:abc", "42", "hi", okFetch);
    expect(calls[0]!.url).toBe("https://api.telegram.org/bot123:abc/sendMessage");
    expect(JSON.parse(calls[0]!.body)).toEqual({ chat_id: "42", text: "hi" });

    const bad = async () => ({ json: async () => ({ ok: false, error_code: 400, description: "Bad Request: chat not found" }) });
    await expect(sendTelegram("t", "1", "x", bad)).rejects.toThrow("chat not found");
  });
});
