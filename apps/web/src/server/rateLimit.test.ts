// Rate-limit core (server/rateLimit.ts hit / clientKey).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { clientKey, hit } = await import("./rateLimit");

describe("hit", () => {
  it("allows max calls per window, then says how long to wait", () => {
    const m = new Map<string, number[]>();
    expect(hit(m, "k", 2, 60, 0)).toBe(0);
    expect(hit(m, "k", 2, 60, 10_000)).toBe(0);
    expect(hit(m, "k", 2, 60, 20_000)).toBe(40); // oldest hit (t=0) leaves the window at 60 s
    expect(hit(m, "other", 2, 60, 20_000)).toBe(0);
  });
  it("frees a slot once the oldest hit leaves the window", () => {
    const m = new Map<string, number[]>();
    hit(m, "k", 1, 60, 0);
    expect(hit(m, "k", 1, 60, 59_000)).toBe(1);
    expect(hit(m, "k", 1, 60, 60_001)).toBe(0);
  });
});

describe("clientKey", () => {
  it("uses the first X-Forwarded-For hop, then X-Real-IP, else local", () => {
    expect(clientKey(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } }))).toBe("1.2.3.4");
    expect(clientKey(new Request("http://x", { headers: { "x-real-ip": "5.6.7.8" } }))).toBe("5.6.7.8");
    expect(clientKey(new Request("http://x"))).toBe("local");
  });
});
