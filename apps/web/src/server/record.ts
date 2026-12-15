// Rent record (Day 11 feature 2): every `Paid` event of a known vault, joined with its obligation,
// plus the permanent on-chain totals. Read-only, no key. docs/04 "Rent record".
import "server-only";
import { contractYears, indexAmount } from "@rentstar/engine";
import { summarize, type ObligationTotals, type PaidRow, type RecordSummary } from "@/lib/record";
import { readActivity } from "./activity";
import { knownVaults } from "./receipt";
import { readVault } from "./vault";

export interface RecordRow extends PaidRow {
  memo: string;
  currency: string;
  localDecimals: number;
  /** Local amount of this occurrence (indexed per contract year), minor units. */
  amountLocal: bigint;
  count: number;
  payee: string;
}

export interface RentRecord {
  vault: string;
  owner: string;
  rows: RecordRow[];
  obligations: ObligationTotals[];
  summary: RecordSummary;
  /** Ladder holds right now: liquid USDC covers every payment due in the horizon. */
  coveredNow: boolean;
  horizonDays: number;
}

const statusTag = (s: unknown): string => (typeof s === "string" ? s : ((s as { tag?: string })?.tag ?? "Unknown"));

export async function readRecord(vault: string): Promise<RentRecord | null> {
  if (!knownVaults().includes(vault)) return null;
  const [activity, snap] = await Promise.all([readActivity(vault), readVault(vault)]);
  const rows: RecordRow[] = [];
  for (const ev of activity.events) {
    if (ev.name !== "Paid") continue;
    const d = ev.data as { id: number; k: number; usdc: string; due: string; paid_at: string };
    const chain = snap.obligations.find((o) => o.id === d.id);
    const eng = snap.state.obligations.find((o) => o.id === d.id);
    if (!chain || !eng) continue;
    const due = BigInt(d.due);
    rows.push({
      txHash: ev.txHash,
      ledger: ev.ledger,
      closedAt: ev.at,
      obligationId: d.id,
      k: d.k,
      usdc: BigInt(d.usdc),
      due,
      paidAt: BigInt(d.paid_at),
      memo: chain.memo,
      currency: chain.currency,
      localDecimals: chain.local_decimals,
      amountLocal: indexAmount(eng.amountLocal, eng.indexationBps, contractYears(eng, due)),
      count: chain.count,
      payee: chain.payee,
    });
  }
  const obligations: ObligationTotals[] = snap.obligations.map((o) => ({
    id: o.id,
    memo: o.memo,
    currency: o.currency,
    count: o.count,
    paidCount: o.paid_count,
    status: statusTag(o.status),
  }));
  const liquid = snap.state.liquid;
  return {
    vault,
    owner: snap.config.owner,
    rows,
    obligations,
    summary: summarize(rows, obligations),
    coveredNow: snap.requiredOnChain !== null && liquid >= snap.requiredOnChain,
    horizonDays: Number(snap.config.horizon_secs / 86_400n),
  };
}
