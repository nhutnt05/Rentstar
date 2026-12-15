import { describe, expect, it } from "vitest";
import { formatFx, formatLocal, formatUsdc, toDecimalString, formatDate, formatDateTime, formatAge, diffBps, formatBps, parseDecimal } from "./format";

describe("toDecimalString", () => {
  it("is exact", () => {
    expect(toDecimalString(437_463_744n, 7)).toBe("43.7463744");
    expect(toDecimalString(1n, 7)).toBe("0.0000001");
    expect(toDecimalString(1_800_000_000n, 7)).toBe("180");
    expect(toDecimalString(-25n, 1)).toBe("-2.5");
    expect(toDecimalString(45_000n, 0)).toBe("45000");
    expect(toDecimalString(123_456_789_012_345_678_901_234_567n, 7)).toBe("12345678901234567890.1234567");
  });
});

describe("formatUsdc", () => {
  it("2 digits half-up with grouping by default", () => {
    expect(formatUsdc(437_463_744n)).toBe("43.75 USDC");
    expect(formatUsdc(12_345_650_000n)).toBe("1,234.57 USDC");
    expect(formatUsdc("1800000000")).toBe("180.00 USDC");
  });
  it("ceil for amounts the user must send, exact with 7 digits", () => {
    expect(formatUsdc(437_400_001n, { rounding: "ceil" })).toBe("43.75 USDC");
    expect(formatUsdc(437_400_001n, { rounding: "floor" })).toBe("43.74 USDC");
    expect(formatUsdc(469_526_708n, { digits: 7, unit: false })).toBe("46.9526708");
  });
  it("negative values", () => expect(formatUsdc(-56_375_458n)).toBe("-5.64 USDC"));
});

describe("formatLocal", () => {
  it("CLP in es-CL (no decimals)", () => expect(formatLocal(45_000n, 0, "CLP")).toBe("$45.000"));
  it("code display next to USDC (no bare $)", () => expect(formatLocal(45_000n, 0, "CLP", { code: true }).replace(/\s/g, " ")).toBe("CLP 45.000"));
  it("TRY in tr-TR", () => expect(formatLocal(2_500_050n, 2, "TRY")).toBe("₺25.000,50"));
  it("ARS in es-AR", () => expect(formatLocal(123_456_789n, 2, "ARS")).toBe("$ 1.234.567,89"));
  it("accepts strings from the API", () => expect(formatLocal("45000", 0, "CLP")).toBe("$45.000"));
});

describe("formatFx", () => {
  it("inverts the oracle price in bigint", () => {
    expect(formatFx(100_000_000_000n, 14, "CLP")).toBe("1 USD = 1,000.00 CLP");
    expect(formatFx(96_594_239_628n, 14, "CLP")).toBe("1 USD = 1,035.26 CLP");
  });
  it("handles a missing price", () => expect(formatFx(0n, 14, "CLP")).toBe("— CLP"));
});

describe("time and bps helpers", () => {
  it("formatDate in UTC", () => {
    expect(formatDate(1_798_329_600n)).toBe("Dec 27, 2026");
    expect(formatDate("1798329600", { year: false })).toBe("Dec 27");
  });
  it("formatDateTime", () => expect(formatDateTime(1_798_329_600 + 3_900)).toBe("Dec 27, 2026, 01:05 UTC"));
  it("formatAge", () => {
    expect(formatAge(45)).toBe("45 s ago");
    expect(formatAge(720)).toBe("12 min ago");
    expect(formatAge(45_720)).toBe("12 h ago");
    expect(formatAge(200_000)).toBe("2 d ago");
  });
  it("diffBps truncates, formatBps pads", () => {
    expect(diffBps(108_315_357_993n, 96_479_022_300n)).toBe(1226n);
    expect(diffBps(1n, 0n)).toBeNull();
    expect(formatBps(1226n)).toBe("+12.26%");
    expect(formatBps(-5)).toBe("-0.05%");
    expect(formatBps(0)).toBe("0.00%");
    expect(formatBps(1200)).toBe("+12.00%");
    expect(formatBps(1210)).toBe("+12.10%");
  });
});

describe("parseDecimal", () => {
  it("parses exactly", () => {
    expect(parseDecimal("180", 7)).toBe(1_800_000_000n);
    expect(parseDecimal("43.7463744", 7)).toBe(437_463_744n);
    expect(parseDecimal("1,234.5", 2)).toBe(123_450n);
    expect(parseDecimal(".5", 7)).toBe(5_000_000n);
    expect(parseDecimal("45000", 0)).toBe(45_000n);
    expect(parseDecimal("12345678901234567890.1234567", 7)).toBe(123_456_789_012_345_678_901_234_567n);
  });
  it("rejects bad input and excess precision", () => {
    for (const bad of ["", ".", "-1", "1e3", "abc", "1.2.3"]) expect(parseDecimal(bad, 7)).toBeNull();
    expect(parseDecimal("1.12345678", 7)).toBeNull();
    expect(parseDecimal("45000.5", 0)).toBeNull();
  });
});
