// lib/walletErrors.ts: no raw WebAuthn text or spec links reach the user.
import { describe, expect, it } from "vitest";
import { cleanMessage, friendlyWalletError, webAuthnKind } from "./walletErrors";

const RAW = "The operation either timed out or was not allowed. See: https://www.w3.org/TR/webauthn-2/#sctn-privacy-considerations-client.";

describe("friendlyWalletError", () => {
  it("maps the browser's NotAllowedError (by name or by message) to a plain sentence without a link", () => {
    const named = Object.assign(new Error(RAW), { name: "NotAllowedError" });
    for (const e of [named, new Error(RAW), RAW]) {
      const m = friendlyWalletError(e);
      expect(m).toMatch(/cancelled or timed out/);
      expect(m).not.toMatch(/https?:|w3\.org/);
    }
  });
  it("knows the other WebAuthn cases", () => {
    expect(webAuthnKind({ name: "InvalidStateError" })).toBe("InvalidStateError");
    expect(webAuthnKind({ name: "SecurityError" })).toBe("SecurityError");
    expect(webAuthnKind(new Error("PublicKeyCredential is not defined"))).toBe("NotSupportedError");
    expect(webAuthnKind(new Error("insufficient balance"))).toBeNull();
  });
  it("keeps other messages but strips links and extra lines", () => {
    expect(cleanMessage("Bad thing happened. See https://example.com/x\nstack…")).toBe("Bad thing happened.");
    expect(friendlyWalletError(new Error("Relayer refused: fee too high"))).toBe("Relayer refused: fee too high");
    expect(friendlyWalletError(new Error("https://only.a/link"))).toMatch(/Something went wrong/);
  });
});
