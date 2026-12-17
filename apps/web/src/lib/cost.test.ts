import { describe, expect, it } from "vitest";
import { formatXlm, RPW, typicalTransferCost } from "./cost";

describe("cost comparison", () => {
  it("6.36% of the payment, rounded half up", () => {
    expect(RPW.bps).toBe(636n);
    expect(typicalTransferCost(2_000_000_000n)).toBe(127_200_000n); // 200 USDC -> 12.72
    expect(typicalTransferCost(477_904_586n)).toBe(30_394_732n); // 47.7904586 -> 3.0394732 (30_394_731.67 rounds up)
  });
  it("formats stroops as XLM", () => {
    expect(formatXlm(9_566n)).toBe("0.0009566");
    expect(formatXlm(10_000_000n)).toBe("1");
    expect(formatXlm(12_500_000n)).toBe("1.25");
    expect(formatXlm(0n)).toBe("0");
  });
});
