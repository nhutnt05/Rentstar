"use client";
// Owner actions signed in the browser wallet (docs/04: deposit, withdraw, add obligation).
// Flow (SDK 17 contract.Client): build = simulate; signAndSend() throws SimulationFailed before the
// wallet is asked to sign if the contract would revert, so a refused action costs no fee.
import type { contract } from "@stellar/stellar-sdk";
import { Client as Vault, Error as VaultErrors } from "rentstar-vault";
import { TESTNET_PASSPHRASE } from "./wallet";

/** Public RPC for the browser. Not TESTNET_RPC_URL: server variables never reach the client. */
export const BROWSER_RPC_URL = process.env.NEXT_PUBLIC_TESTNET_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";

type Kit = typeof import("@creit-tech/stellar-wallets-kit/sdk").StellarWalletsKit;

/** Vault client for a passkey owner: simulates with the relayer as source; the sponsor route pays. */
export function passkeyWriter(vault: string, relayer: string): Vault {
  return new Vault({ contractId: vault, networkPassphrase: TESTNET_PASSPHRASE, rpcUrl: BROWSER_RPC_URL, publicKey: relayer });
}

export function vaultWriter(vault: string, address: string, kit: Kit): Vault {
  return new Vault({
    contractId: vault,
    networkPassphrase: TESTNET_PASSPHRASE,
    rpcUrl: BROWSER_RPC_URL,
    publicKey: address,
    signTransaction: (xdr: string) => kit.signTransaction(xdr, { networkPassphrase: TESTNET_PASSPHRASE, address }),
  });
}

export interface TxOk<T> {
  hash: string;
  result: T;
}

export class TxError extends Error {
  constructor(
    message: string,
    /** Contract error name when the vault reverted (e.g. "LadderBreach"). */
    readonly contractError: string | null = null,
    readonly code: number | null = null,
    readonly rejected = false,
    /** True when the contract refused during simulation: nothing was submitted, no fee. */
    readonly simulated = false,
  ) {
    super(message);
  }
}

/** Plain-language reasons for the vault errors an owner action can hit (docs/02 §5.5). */
export const EXPLAIN: Record<string, string> = {
  LadderBreach:
    "The vault would hold less liquid USDC than the reserve for rent due inside the reserve window. Only the surplus can leave.",
  NotAuthorized: "Only the vault owner can do this. Connect the owner's wallet.",
  InvalidObligation:
    "The contract rejected the obligation: check amount > 0, first due not in the past (vault clock), 1–36 payments, memo ≤ 64 bytes, and the payee is not the vault.",
  TooManyObligations: "The vault already has 24 active obligations (the maximum).",
  PriceUnavailable: "No oracle price for this currency yet.",
  StalePrice: "The oracle price is too old. The relayer must push a fresh price first.",
  InvalidAmount: "Amount must be greater than 0.",
  MathOverflow: "Amount too large.",
};

const vaultError = (code: number): string | null =>
  (VaultErrors as Record<number, { message: string } | undefined>)[code]?.message ?? null;

/**
 * Vault error codes each action can raise (from contracts/vault/src/lib.rs). The simulation error
 * only says "Error(Contract, #n)" without naming the contract, and the USDC token's codes overlap
 * ours (verified on testnet: withdrawing more than liquid fails with the token's #10, which in our
 * table would read "ExposureLimit"). So a code outside this list is reported as a token error.
 */
export const ACTION_CODES = {
  deposit: [22], // InvalidAmount
  withdraw: [3, 4, 5, 18, 22], // LadderBreach, PriceUnavailable, StalePrice (assert_ladder), MathOverflow, InvalidAmount
  addObligation: [4, 5, 15, 16], // PriceUnavailable, StalePrice, TooManyObligations, InvalidObligation
} as const;
export type Action = keyof typeof ACTION_CODES;

/** Map an SDK / wallet error to a TxError for `action`. */
export function toTxError(e: unknown, action: Action): TxError {
  const msg = String((e as { message?: string })?.message ?? e);
  const m = /Error\(Contract, #(\d+)\)/.exec(msg);
  if (!m) {
    if (/reject|declin|denied|cancel/i.test(msg)) return new TxError("You rejected the request in your wallet.", null, null, true);
    return new TxError(msg.split("\n")[0] ?? msg);
  }
  const code = Number(m[1]);
  const simulated = /simulation failed/i.test(msg);
  const name = (ACTION_CODES[action] as readonly number[]).includes(code) ? vaultError(code) : null;
  if (name) return new TxError(EXPLAIN[name] ?? name, name, code, false, simulated);
  return new TxError(
    `The USDC token refused the transfer (token error #${code}). ` +
      (action === "deposit" ? "Check the wallet's USDC balance and trustline." : "The vault does not hold that much liquid USDC."),
    null,
    code,
    false,
    simulated,
  );
}

/** Built call as runTx needs it (an AssembledTransaction). */
export type Built<T> = { signAndSend: () => Promise<{ result: T; sendTransactionResponse?: { hash: string } }> };
/** Passkey path: sign the auth entries and submit through the sponsor route (lib/wallet.tsx). */
export type Submit = <T>(tx: contract.AssembledTransaction<T>) => Promise<TxOk<T>>;

/**
 * Simulate, sign in the wallet, send, wait. Resolves with the tx hash and the return value.
 * With `submit` (passkey account), the built call is handed to it instead of signAndSend().
 */
export async function runTx<T>(action: Action, build: () => Promise<Built<T>>, submit?: Submit): Promise<TxOk<T>> {
  try {
    const tx = await build();
    if (submit) return await submit(tx as unknown as contract.AssembledTransaction<T>);
    const sent = await tx.signAndSend();
    return { hash: sent.sendTransactionResponse?.hash ?? "", result: sent.result };
  } catch (e) {
    throw toTxError(e, action);
  }
}
