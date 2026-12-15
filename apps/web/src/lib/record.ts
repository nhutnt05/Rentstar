// Rent record (Day 11 feature 2): a tenant's on-time payment history, built from the vault's
// `Paid` events (RPC keeps ~7 days on testnet) and each obligation's on-chain `paid_count`
// (permanent). Pure: unit-tested, no chain access. Money stays bigint.

export interface PaidRow {
  txHash: string;
  ledger: number;
  /** Ledger close time (ISO). */
  closedAt: string;
  obligationId: number;
  k: number;
  usdc: bigint;
  /** Vault clock, unix seconds. */
  due: bigint;
  paidAt: bigint;
}

export interface ObligationTotals {
  id: number;
  memo: string;
  currency: string;
  count: number;
  paidCount: number;
  status: string;
}

export interface RecordSummary {
  /** Payments settled on chain (Σ paid_count): permanent, includes ones older than the event window. */
  settledOnChain: number;
  /** Payments with a readable Paid event (inside the RPC window). */
  withDetails: number;
  onTime: number;
  late: number;
  /** Consecutive on-time payments, newest first, among the detailed ones. */
  currentStreak: number;
  totalUsdc: bigint;
  /** Unpaid occurrences still scheduled on active obligations. */
  remaining: number;
}

export const isOnTime = (r: Pick<PaidRow, "due" | "paidAt">) => r.paidAt <= r.due;

/** Whole days late, rounded up (0 when on time). */
export const daysLate = (r: Pick<PaidRow, "due" | "paidAt">): bigint => (isOnTime(r) ? 0n : (r.paidAt - r.due + 86_399n) / 86_400n);

/** Newest payment first; ties (same ledger) by obligation then occurrence. */
export function sortRows<T extends PaidRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.ledger - a.ledger || b.obligationId - a.obligationId || b.k - a.k);
}

export function summarize(rows: PaidRow[], obligations: ObligationTotals[]): RecordSummary {
  const sorted = sortRows(rows);
  let streak = 0;
  for (const r of sorted) {
    if (!isOnTime(r)) break;
    streak++;
  }
  const onTime = rows.filter(isOnTime).length;
  return {
    settledOnChain: obligations.reduce((n, o) => n + o.paidCount, 0),
    withDetails: rows.length,
    onTime,
    late: rows.length - onTime,
    currentStreak: streak,
    totalUsdc: rows.reduce((s, r) => s + r.usdc, 0n),
    remaining: obligations.filter((o) => o.status === "Active").reduce((n, o) => n + Math.max(0, o.count - o.paidCount), 0),
  };
}
