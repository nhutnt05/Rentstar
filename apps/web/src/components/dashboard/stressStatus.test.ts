import { describe, expect, it } from "vitest";
import { stressStatus } from "./stressStatus";

describe("stressStatus", () => {
  const liquid = 470_000_000n;
  it("green when liquid covers the reserve", () => expect(stressStatus({ requiredReserve: "470000000", shortfall: "0" }, liquid)).toBe("ok"));
  it("amber when only a recall from yield covers it", () =>
    expect(stressStatus({ requiredReserve: "526412640", shortfall: "0" }, liquid)).toBe("recall"));
  it("red when short even after recalls", () => expect(stressStatus({ requiredReserve: "999", shortfall: "1" }, "0")).toBe("short"));
});
