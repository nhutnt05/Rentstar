import { describe, expect, it } from "vitest";
import { withVault } from "./vaultParam";

const V = "CB24OWGSDIZJFGNXOJS6DEVOVAYSQXUZFKAO3IA3AI2P4IHWEMDXOMXU";

describe("withVault", () => {
  it("adds vault= to /api URLs, keeping other params", () => {
    expect(withVault("/api/state", V)).toBe(`/api/state?vault=${V}`);
    expect(withVault("/api/proposals?lang=es", V)).toBe(`/api/proposals?lang=es&vault=${V}`);
  });
  it("leaves URLs that already name a vault, non-API URLs, and no selection unchanged", () => {
    expect(withVault(`/api/escrows?vault=CMAIN&v=1`, V)).toBe(`/api/escrows?vault=CMAIN&v=1`);
    expect(withVault("/app/deposit", V)).toBe("/app/deposit");
    expect(withVault("/api/state", null)).toBe("/api/state");
  });
});
