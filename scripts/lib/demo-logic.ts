// Pure helpers for the demo controls (tested). Times are unix seconds (bigint, like the contract).

export const DAY = 86_400n;
/** Land this far inside the pay window, like e2e.ts (keeper pays from due − pay_lead). */
export const PAY_WINDOW_MARGIN = 60n;

export interface DueLike {
  status: string | { tag: string };
  first_due: bigint;
  interval_secs: bigint;
  count: number;
  paid_count: number;
}

const tag = (s: DueLike["status"]) => (typeof s === "string" ? s : s.tag);

/** Earliest unpaid due date among active obligations, or null. */
export function nextDue(obligations: DueLike[]): bigint | null {
  let best: bigint | null = null;
  for (const o of obligations) {
    if (tag(o.status) !== "Active" || o.paid_count >= o.count) continue;
    const due = o.first_due + o.interval_secs * BigInt(o.paid_count);
    if (best === null || due < best) best = due;
  }
  return best;
}

export type TimeTarget = { days: number } | { to: "next-due" };

export interface OffsetPlan {
  /** New absolute offset for vault and pool (monotonic: never below `offset`). */
  offset: bigint;
  /** Vault time after the move. */
  now: bigint;
  note: string;
}

/**
 * New demo offset. `+days`: offset + days. `next-due`: move to due − payLead + 60 s so the keeper can
 * pay; null when that moment is already reached (nothing to do: run the keeper).
 */
export function planOffset(
  target: TimeTarget,
  cur: { offset: bigint; now: bigint; payLead: bigint; obligations: DueLike[] },
): OffsetPlan | null {
  if ("days" in target) {
    const delta = BigInt(target.days) * DAY;
    return { offset: cur.offset + delta, now: cur.now + delta, note: `+${target.days} days` };
  }
  const due = nextDue(cur.obligations);
  if (due === null) return null;
  const at = due - cur.payLead + PAY_WINDOW_MARGIN;
  if (at <= cur.now) return null;
  const delta = at - cur.now;
  return { offset: cur.offset + delta, now: at, note: `to the pay window of the payment due ${new Date(Number(due) * 1000).toISOString().slice(0, 10)}` };
}
