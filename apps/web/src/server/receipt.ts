// Public rent receipt (docs/10 §5): finds the vault `Paid` event of a transaction among our vaults
// (demo, Türkiye, passkey vaults) and joins it with the obligation. Read-only, no key.
import "server-only";
import { contractYears, indexAmount } from "@rentstar/engine";
import { rpc } from "@stellar/stellar-sdk";
import { readActivity } from "./activity";
import { registry } from "./sponsor";
import { deployments, readVault } from "./vault";

export interface Receipt {
  vault: string;
  txHash: string;
  ledger: number;
  /** Ledger close time (real time, ISO). */
  closedAt: string;
  obligationId: number;
  /** Occurrence index (0 = first payment). */
  k: number;
  count: number;
  usdc: bigint;
  /** Local amount of this occurrence (indexed per contract year), minor units. */
  amountLocal: bigint;
  localDecimals: number;
  currency: string;
  payee: string;
  memo: string;
  /** Vault clock (includes the demo offset), unix seconds. */
  due: bigint;
  paidAt: bigint;
  onTime: boolean;
  /** Network fee the tx was charged (stroops of XLM, paid by whoever sent it, e.g. the keeper); null when RPC no longer has the tx. */
  feeStroops: bigint | null;
}

const rpcUrl = () => process.env.TESTNET_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";

/** Fee charged, via RPC getTransaction + inspectChargedFees (SDK 17.5). RPC keeps about a week of history. */
async function feeCharged(txHash: string): Promise<bigint | null> {
  try {
    const tx = await new rpc.Server(rpcUrl()).getTransaction(txHash);
    if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) return null;
    return BigInt(rpc.inspectChargedFees(tx).charged.total);
  } catch {
    return null;
  }
}

export const isTxHash = (s: string) => /^[0-9a-f]{64}$/.test(s);

/** Vaults we can issue receipts and rent records for (demo, Türkiye, Trustless Work evidence, sandbox vaults). */
export function knownVaults(): string[] {
  const d = deployments();
  const list = [d.contracts.vault, d.trVault?.vault, d.twVault?.vault, ...Object.values(registry()).map((e) => e.vault)];
  return [...new Set(list.filter((v): v is string => Boolean(v)))];
}

export async function findReceipt(txHash: string): Promise<Receipt | null> {
  for (const vault of knownVaults()) {
    const a = await readActivity(vault).catch(() => null);
    const ev = a?.events.find((e) => e.txHash === txHash && e.name === "Paid");
    if (!ev) continue;
    const data = ev.data as { id: number; k: number; usdc: string; due: string; paid_at: string };
    const snap = await readVault(vault);
    const chain = snap.obligations.find((o) => o.id === data.id);
    const eng = snap.state.obligations.find((o) => o.id === data.id);
    if (!chain || !eng) return null;
    const due = BigInt(data.due);
    const paidAt = BigInt(data.paid_at);
    return {
      vault,
      txHash,
      ledger: ev.ledger,
      closedAt: ev.at,
      obligationId: data.id,
      k: data.k,
      count: chain.count,
      usdc: BigInt(data.usdc),
      amountLocal: indexAmount(eng.amountLocal, eng.indexationBps, contractYears(eng, due)),
      localDecimals: chain.local_decimals,
      currency: chain.currency,
      payee: chain.payee,
      memo: chain.memo,
      due,
      paidAt,
      onTime: paidAt <= due,
      feeStroops: await feeCharged(txHash),
    };
  }
  return null;
}
