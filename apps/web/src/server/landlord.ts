// Landlord view (docs/10 §6): a Trustless Work escrow and the Rentstar obligation that pays into it.
import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import type { ObligationJson } from "@/lib/api";
import { monthRows, type EscrowJson, type MonthRow } from "@/lib/escrow";
import { registry } from "./sponsor";
import { escrowState } from "./tw";
import { deployments, readVault } from "./vault";

export interface LandlordView {
  escrow: EscrowJson;
  vault: string | null;
  obligation: ObligationJson | null;
  months: MonthRow[];
}

export async function landlordView(escrowId: string): Promise<LandlordView | null> {
  if (!StrKey.isValidContract(escrowId)) return null;
  const escrow = await escrowState(escrowId);
  if (!escrow) return null;
  const d = deployments();
  const vaults = [...new Set([d.contracts.vault, d.trVault?.vault, d.twVault?.vault, ...Object.values(registry()).map((e) => e.vault)])].filter(
    (v): v is string => Boolean(v),
  );
  for (const vault of vaults) {
    const snap = await readVault(vault).catch(() => null);
    const o = snap?.obligations.find((x) => x.payee === escrowId);
    if (!o) continue;
    const obligation: ObligationJson = {
      ...o,
      amount_local: o.amount_local.toString(),
      first_due: o.first_due.toString(),
      interval_secs: o.interval_secs.toString(),
      created_at: o.created_at.toString(),
      status: o.status.tag,
    };
    return { escrow, vault, obligation, months: monthRows(obligation, escrow) };
  }
  return { escrow, vault: null, obligation: null, months: [] };
}
