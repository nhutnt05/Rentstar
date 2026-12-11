import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyBpsUp, ceilDiv, EngineError, indexAmount, toUsdc } from "./index.js";

interface Vector {
  name: string;
  amount_local: string;
  local_dec: number;
  price: string;
  price_dec: number;
  bps?: number;
  years?: number;
  expected: string;
}

// Shared with contracts/shared (Rust): both must produce the same integers.
const { vectors } = JSON.parse(
  readFileSync(new URL("../../../fixtures/math_vectors.json", import.meta.url), "utf8"),
) as { vectors: Vector[] };

describe("fixtures/math_vectors.json (same vectors as the Rust tests)", () => {
  it("has vectors", () => expect(vectors.length).toBeGreaterThanOrEqual(16));
  for (const v of vectors) {
    it(v.name, () => {
      const a = BigInt(v.amount_local);
      const p = BigInt(v.price);
      let got: bigint;
      if (v.years !== undefined) got = toUsdc(indexAmount(a, v.bps ?? 0, v.years), v.local_dec, p, v.price_dec);
      else if (v.bps !== undefined) got = applyBpsUp(toUsdc(a, v.local_dec, p, v.price_dec), v.bps);
      else got = toUsdc(a, v.local_dec, p, v.price_dec);
      expect(got).toBe(BigInt(v.expected));
    });
  }
});

describe("errors match the contract (MathOverflow)", () => {
  const overflow = (f: () => unknown) => expect(f).toThrow(new EngineError("MathOverflow"));
  it("ceilDiv rejects negative numerator and non-positive divisor", () => {
    overflow(() => ceilDiv(-1n, 2n));
    overflow(() => ceilDiv(1n, 0n));
    expect(ceilDiv(0n, 5n)).toBe(0n);
    expect(ceilDiv(11n, 5n)).toBe(3n);
  });
  it("i128 overflow in toUsdc", () => overflow(() => toUsdc(1n << 100n, 0, 1n << 30n, 14)));
  it("negative amount", () => overflow(() => toUsdc(-1n, 0, 1n, 14)));
});
