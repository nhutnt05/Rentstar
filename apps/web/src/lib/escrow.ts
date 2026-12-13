// Trustless Work escrow as the payee of a rent obligation (docs/03 §6, docs/09 §3). Pure, tested.
//
// Milestone 0 = security deposit, milestone k+1 = rent occurrence k. A TW milestone amount is fixed
// at deploy and cannot change once the escrow holds funds (TW docs, Update Escrow), while pay()
// sends the USDC for the local rent at the FX rate of that day. Decision 2026-12-13 (docs/03 §6):
// milestone k+1 = the engine's USDC for occurrence k at today's rate (exact stroops, rounded up like
// the contract); any FX difference stays in the escrow and the dispute resolver pays it to the
// landlord at lease end (withdraw-remaining-funds).
import { occurrenceUsdc, dueAt, type Obligation, type PriceInfo } from "@rentstar/engine";
import type { Big, ObligationJson } from "./api";

/** The obligation terms the milestones were computed from (AddArgs subset). */
export interface EscrowTerms {
  currency: string;
  amount_local: bigint;
  local_decimals: number;
  first_due: bigint;
  interval_secs: bigint;
  count: number;
  indexation_bps: number;
}

export interface MilestoneInput {
  description: string;
  /** Stroops. */
  amount: bigint;
}

/** Milestones for a new escrow: deposit, then one per payment at `price` (engine math, ceil). */
export function escrowMilestones(t: EscrowTerms, price: PriceInfo, deposit: bigint): MilestoneInput[] {
  if (deposit <= 0n) throw new Error("deposit must be > 0");
  const o: Obligation = {
    id: -1, currency: t.currency, amountLocal: t.amount_local, localDecimals: t.local_decimals, firstDue: t.first_due,
    intervalSecs: t.interval_secs, count: t.count, paidCount: 0, indexationBps: t.indexation_bps, createdAt: 0n, status: "Active",
  };
  const out: MilestoneInput[] = [{ description: "Security deposit", amount: deposit }];
  for (let k = 0; k < t.count; k++) {
    const label = t.count === 1 ? "Rent" : `Rent month ${k + 1}`;
    out.push({ description: label, amount: occurrenceUsdc(o, dueAt(o, k), price) });
  }
  return out;
}

/** Key of the terms: the escrow made for one set of terms must not back another. */
export const termsKey = (t: EscrowTerms): string =>
  [t.currency, t.amount_local, t.local_decimals, t.first_due, t.interval_secs, t.count, t.indexation_bps].join("|");

// ---- status per month (/app) --------------------------------------------------------------------

export interface EscrowMilestoneJson {
  description: string;
  amount: Big;
  receiver: string;
  status: string;
  approved: boolean;
  released: boolean;
  disputed: boolean;
}

export interface EscrowJson {
  contractId: string;
  engagementId: string;
  approver: string;
  releaseSigner: string;
  receiver: string;
  /** Escrow USDC balance (stroops), null if unreadable. */
  balance: Big | null;
  milestones: EscrowMilestoneJson[];
}

export type MonthState = "scheduled" | "funded" | "approved" | "released";

export interface MonthRow {
  /** Occurrence index in the obligation (0-based); milestone index = k + 1. */
  k: number;
  milestone: number;
  due: bigint;
  amount: bigint;
  /** The vault paid this occurrence into the escrow. */
  funded: boolean;
  approved: boolean;
  released: boolean;
  state: MonthState;
}

/**
 * One row per rent payment. "funded" comes from the vault (paid_count: pay() sent the USDC to the
 * escrow), approved / released from the escrow contract's milestone flags.
 */
export function monthRows(o: ObligationJson, e: EscrowJson): MonthRow[] {
  const rows: MonthRow[] = [];
  const first = BigInt(o.first_due);
  const step = BigInt(o.interval_secs);
  for (let k = 0; k < o.count; k++) {
    const m = e.milestones[k + 1];
    if (!m) break;
    const funded = k < o.paid_count;
    const state: MonthState = m.released ? "released" : m.approved ? "approved" : funded ? "funded" : "scheduled";
    rows.push({ k, milestone: k + 1, due: first + step * BigInt(k), amount: BigInt(m.amount), funded, approved: m.approved, released: m.released, state });
  }
  return rows;
}

/** What the release signer still has to sign for a funded month: approve, then release. */
export function nextSteps(r: MonthRow): ("approve" | "release")[] {
  if (!r.funded || r.released) return [];
  return r.approved ? ["release"] : ["approve", "release"];
}
