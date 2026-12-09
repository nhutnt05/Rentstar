import { describe, expect, it } from "vitest";
import { rescale, shouldPush } from "./relay.js";

describe("rescale", () => {
  it("is identity for equal decimals", () => expect(rescale(97214165191n, 14, 14)).toBe(97214165191n));
  it("scales up exactly", () => expect(rescale(123n, 8, 14)).toBe(123_000_000n));
  it("scales down half-up", () => {
    expect(rescale(1_499_999n, 14, 8)).toBe(1n);
    expect(rescale(1_500_000n, 14, 8)).toBe(2n);
  });
});

describe("shouldPush", () => {
  const q = (price: bigint, timestamp: bigint) => ({ price, timestamp });
  it("pushes when mock is empty", () => expect(shouldPush(q(5n, 10n), undefined)).toBe(true));
  it("pushes only strictly newer", () => {
    expect(shouldPush(q(5n, 11n), q(4n, 10n))).toBe(true);
    expect(shouldPush(q(5n, 10n), q(4n, 10n))).toBe(false);
    expect(shouldPush(q(5n, 9n), q(4n, 10n))).toBe(false);
  });
  it("never pushes a missing or non-positive price", () => {
    expect(shouldPush(undefined, undefined)).toBe(false);
    expect(shouldPush(q(0n, 11n), undefined)).toBe(false);
  });
});
