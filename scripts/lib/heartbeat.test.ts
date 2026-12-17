import { describe, expect, it } from "vitest";
import { healthOf, parseBeat } from "./heartbeat";

const now = Date.parse("2026-12-17T12:00:00Z");
const ago = (s: number) => new Date(now - s * 1000).toISOString();

describe("healthOf", () => {
  it("live within two intervals plus grace, error if the pass failed", () => {
    expect(healthOf({ ts: ago(100), intervalSecs: 300, ok: true }, now)).toMatchObject({ status: "live", ageSecs: 100 });
    expect(healthOf({ ts: ago(660), intervalSecs: 300, ok: true }, now).status).toBe("live");
    expect(healthOf({ ts: ago(100), intervalSecs: 300, ok: false, note: "rpc down" }, now)).toMatchObject({ status: "error", note: "rpc down" });
  });

  it("late after two intervals, down after six or when never seen", () => {
    expect(healthOf({ ts: ago(661), intervalSecs: 300, ok: true }, now).status).toBe("late");
    expect(healthOf({ ts: ago(1860), intervalSecs: 300, ok: true }, now).status).toBe("late");
    expect(healthOf({ ts: ago(1861), intervalSecs: 300, ok: true }, now).status).toBe("down");
    expect(healthOf(undefined, now)).toEqual({ status: "down", ageSecs: null, lastTs: null, note: null });
    expect(healthOf({ ts: "garbage", intervalSecs: 300, ok: true }, now).status).toBe("down");
  });
});

describe("parseBeat", () => {
  it("keeps a well-formed beat and rejects malformed ones", () => {
    expect(parseBeat(JSON.stringify({ ts: ago(5), intervalSecs: 300, ok: true, pid: 1 }))).toEqual({ ts: ago(5), intervalSecs: 300, ok: true });
    expect(parseBeat(JSON.stringify({ ts: ago(5), intervalSecs: "300", ok: true }))).toBeNull();
    expect(parseBeat("{")).toBeNull();
    expect(parseBeat(null)).toBeNull();
  });
});
