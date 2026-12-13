// Passkey smart account flows (smart-account-kit 0.11, github.com/stellar/smart-account-kit),
// framework-free so a Node script can drive them with a software authenticator. Browser wrapper:
// lib/passkey.ts. DEMO, UNAUDITED: the SDK says "Unaudited integration software" (README).
//
// Kit API used (installed typings, dist/kit.d.ts): `new SmartAccountKit({rpcUrl, networkPassphrase,
// accountWasmHash, webauthnVerifierAddress, …})`, `createWallet(appName, userName, {autoSubmit:false})`
// → `{contractId, credentialId, relayerPayload: {func, auth}}` ("Signed auth-entry payload for the
// shared deployer's relayer-only route"), `connectWallet({contractId, credentialId} | {prompt})`,
// `sign(tx, {resolveContextRuleIds})` ("Sign non-administrative auth entries only").
// `signAndSubmit(tx)` ("Sign, re-simulate, and submit a non-administrative transaction").
// Fees: no third-party relayer: `relayerUrl` points at our own POST /api/passkey/sponsor, which
// speaks the kit's relayer protocol and pays with the server's RELAYER key. The kit then verifies
// the deploy from RPC itself (birth provenance) and resolves context rules itself.
import type { contract } from "@stellar/stellar-sdk";
import type { SmartAccountConfig, SmartAccountKit } from "smart-account-kit";
import { SMART_ACCOUNT_WASM_HASH, WEBAUTHN_VERIFIER } from "./passkeyConfig";

export const PASSKEY_APP = "Rentstar";
/** `origin`: where our API runs (relayerUrl = origin + /api/passkey/sponsor). */
export async function makeKit(origin: string, cfg: Pick<SmartAccountConfig, "rpcUrl" | "networkPassphrase"> & Partial<SmartAccountConfig>): Promise<SmartAccountKit> {
  const { SmartAccountKit } = await import("smart-account-kit");
  return new SmartAccountKit({
    accountWasmHash: SMART_ACCOUNT_WASM_HASH,
    webauthnVerifierAddress: WEBAUTHN_VERIFIER,
    rpName: PASSKEY_APP,
    relayerUrl: `${origin}/api/passkey/sponsor`,
    ...cfg,
  });
}

/** Creates the passkey + smart account (deploy sponsored by our server) and connects to it. */
export async function createAccount(kit: SmartAccountKit, userName: string): Promise<{ contractId: string; credentialId: string; hash: string }> {
  const created = await kit.createWallet(PASSKEY_APP, userName, { autoSubmit: true });
  const r = created.submitResult;
  if (!r) throw new Error("smart account deploy: no submit result");
  if (!r.success) throw r.error;
  return { contractId: created.contractId, credentialId: created.credentialId, hash: r.hash ?? "" };
}

/**
 * Signs the smart account's auth entries of an assembled call (built with any existing account as
 * simulation source, e.g. the relayer's public key) and submits it through our sponsor route.
 */
export async function sponsorAssembled<T>(kit: SmartAccountKit, tx: contract.AssembledTransaction<T>): Promise<{ hash: string }> {
  const r = await kit.signAndSubmit(tx);
  if (!r.success) throw r.error;
  return { hash: r.hash ?? "" };
}
