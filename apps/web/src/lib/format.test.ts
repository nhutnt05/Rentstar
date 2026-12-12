import { describe, expect, it } from "vitest";
import { formatFx, formatLocal, formatUsdc, toDecimalString } from "./format";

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
