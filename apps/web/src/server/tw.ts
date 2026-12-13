// Server-only Trustless Work glue for the web app (docs/03 §6). The server builds unsigned XDR with
// TW_API_KEY (never sent to the browser) and submits what the owner's wallet signed. It holds no key:
// every escrow tx is signed in the wallet.
import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { readEscrow, TwError, type ChainEscrow } from "@rentstar/scripts/tw";
import type { EscrowJson } from "@/lib/escrow";
import { BadRequest, deployments, tokenBalance } from "./vault";

export { TwError };

/** Rentstar platform address: platform role + dispute resolver (lease-end sweep). Public key only. */
export function platformAddress(): string {
  const a = deployments().identities.admin;
  if (!a || !StrKey.isValidEd25519PublicKey(a)) throw new Error("deployments/testnet.json has no admin identity");
  return a;
}

export const MAX_MILESTONES = 37; // deposit + MAX_COUNT (36) payments

/** Parses `[{description, amount: "stroops"}]` from the browser; amounts are re-checked as integers > 0. */
export function parseMilestones(v: unknown): { description: string; amount: bigint }[] {
  if (!Array.isArray(v) || v.length < 2 || v.length > MAX_MILESTONES) throw new BadRequest(`milestones: 2 to ${MAX_MILESTONES} items`);
  return v.map((m, i) => {
    const d = (m as { description?: unknown })?.description;
    const a = (m as { amount?: unknown })?.amount;
    if (typeof d !== "string" || d.length === 0 || d.length > 64) throw new BadRequest(`milestones[${i}].description`);
    if (typeof a !== "string" || !/^[1-9]\d{0,17}$/.test(a)) throw new BadRequest(`milestones[${i}].amount: stroops as a decimal string > 0`);
    return { description: d, amount: BigInt(a) };
  });
}

export function toEscrowJson(contractId: string, e: ChainEscrow, balance: bigint | null): EscrowJson {
  return {
    contractId,
    engagementId: e.engagement_id,
    approver: e.roles.approver,
    releaseSigner: e.roles.release_signer,
    receiver: e.milestones[0]?.receiver ?? e.roles.service_provider,
    balance: balance === null ? null : balance.toString(),
    milestones: e.milestones.map((m) => ({
      description: m.description,
      amount: m.amount.toString(),
      receiver: m.receiver,
      status: m.status,
      approved: m.flags.approved,
      released: m.flags.released,
      disputed: m.flags.disputed,
    })),
  };
}

/** Escrow state from the contract (`get_escrow`), or null if `id` is not a TW escrow. */
export async function escrowState(id: string): Promise<EscrowJson | null> {
  let e: ChainEscrow;
  try {
    e = await readEscrow(id);
  } catch {
    return null;
  }
  if (!e || !Array.isArray(e.milestones)) return null;
  const balance = await tokenBalance(deployments().usdc, id).catch(() => null);
  return toEscrowJson(id, e, balance);
}
