// Sponsor allow-list (server/sponsor.ts classify): what the relayer key pays for.
import { describe, expect, it, vi } from "vitest";
import { Address, Keypair, nativeToScVal, Operation, StrKey, xdr } from "@stellar/stellar-sdk";

vi.mock("server-only", () => ({}));
const { classify } = await import("./sponsor");
const { BadRequest } = await import("./vault");

const HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const VAULT = StrKey.encodeContract(Buffer.alloc(32, 7));
const SOURCE = Keypair.random().publicKey();

/** Host function of a built operation (SDK 17 XDR bodies are discriminated by `type`). */
function hostFn(op: xdr.Operation): xdr.HostFunction {
  const b = xdr.Operation.fromXdr(op.toXdr("base64"), "base64").body;
  if (b.type !== "invokeHostFunction") throw new Error("not an invokeHostFunction op");
  return b.invokeHostFunctionOp.hostFunction;
}
function invoke(fn: string, args: xdr.ScVal[] = [nativeToScVal(1n, { type: "i128" })]): xdr.HostFunction {
  const op = Operation.invokeContractFunction({ source: SOURCE, contract: VAULT, function: fn, args });
  return hostFn(op);
}
const KEEPER = Keypair.random().publicKey();
function deploy(wasmHash: string): xdr.HostFunction {
  const op = Operation.createCustomContract({ address: new Address(SOURCE), wasmHash: Buffer.from(wasmHash, "hex"), salt: Buffer.alloc(32, 1) });
  return hostFn(op);
}
const sourceAuth = new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: Address.fromString(VAULT).toScAddress(), functionName: "deposit", args: [] }),
    ),
    subInvocations: [],
  }),
});

describe("classify", () => {
  it("sponsors the vault calls a tenant needs", () => {
    for (const fn of ["deposit", "withdraw", "add_obligation"]) {
      expect(classify(invoke(fn), [], HASH)).toEqual({ kind: "vault-call", contract: VAULT, fn });
    }
  });
  it("refuses other functions (e.g. set_agent, transfer)", () => {
    expect(() => classify(invoke("set_agent"), [], HASH)).toThrow(BadRequest);
    expect(() => classify(invoke("transfer"), [], HASH)).toThrow(/not sponsored/);
  });
  it("sponsors only the smart-account WASM deploy", () => {
    expect(classify(deploy(HASH), [], HASH)).toEqual({ kind: "deploy-account", wasmHash: HASH });
    expect(() => classify(deploy("ab".repeat(32)), [], HASH)).toThrow(/smart-account WASM/);
  });
  it("refuses WASM upload", () => {
    const f = xdr.HostFunction.hostFunctionTypeUploadContractWasm(Buffer.from([0, 97, 115, 109]));
    expect(() => classify(f, [], HASH)).toThrow(/not sponsored/);
  });
  it("refuses source-account auth (it would be the relayer's own authority)", () => {
    expect(() => classify(invoke("deposit"), [sourceAuth], HASH)).toThrow(/source-account/);
  });
  it("sponsors set_demo_operator only with the keeper as operator", () => {
    const op = (a: string) => invoke("set_demo_operator", [new Address(a).toScVal()]);
    expect(classify(op(KEEPER), [], HASH, KEEPER)).toEqual({ kind: "vault-call", contract: VAULT, fn: "set_demo_operator" });
    expect(() => classify(op(SOURCE), [], HASH, KEEPER)).toThrow(/keeper as operator/);
    expect(() => classify(invoke("set_demo_operator", [xdr.ScVal.scvVoid()]), [], HASH, KEEPER)).toThrow(/keeper as operator/);
    expect(() => classify(op(KEEPER), [], HASH)).toThrow(/keeper as operator/);
  });
});
