import { expect, test } from "vitest";
import { USDC_DECIMALS } from "./index.js";

test("USDC has 7 decimals", () => {
  expect(USDC_DECIMALS).toBe(7n);
});
