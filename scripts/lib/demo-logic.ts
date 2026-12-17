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

// ---- Ladder check (judge tour): simulate the owner's withdraw() without signing ----

/** Contract error code in a simulation error ("HostError: Error(Contract, #3)"), or null. */
export function contractErrorCode(simError: string | null | undefined): number | null {
  const m = /Error\(Contract, #(\d+)\)/.exec(simError ?? "");
  return m ? Number(m[1]) : null;
}

export const LADDER_BREACH = 3;

/** Withdraw amounts to simulate: everything liquid, and the excess over the reserve (if any). */
export function ladderProbeAmounts(liquid: bigint, reserve: bigint): { all: bigint | null; excess: bigint | null } {
  return { all: liquid > 0n ? liquid : null, excess: liquid - reserve > 0n ? liquid - reserve : null };
}

export interface LadderProbe {
  liquid: bigint;
  reserve: bigint;
  /** Simulation error of withdraw(all liquid); null = it would pass; undefined = not simulated. */
  allError?: string | null;
  /** Simulation error of withdraw(excess); null = it would pass; undefined = not simulated. */
  excessError?: string | null;
}

/** Outcome of the ladder check. `ok` = the contract behaved as the ladder promises. */
export function ladderProbeResult(p: LadderProbe, fmt: (v: bigint) => string): { ok: boolean; message: string } {
  const sim = "Simulated on testnet RPC with the vault's real state; nothing was signed or sent.";
  if (p.allError === undefined) return { ok: true, message: `The vault holds no liquid USDC, so there is nothing to withdraw. ${sim}` };
  if (p.allError === null) {
    return { ok: true, message: `Nothing is reserved right now (no payment due soon), so withdrawing all ${fmt(p.liquid)} USDC would pass. ${sim}` };
  }
  const code = contractErrorCode(p.allError);
  if (code !== LADDER_BREACH) return { ok: false, message: `withdraw(${fmt(p.liquid)}) failed for another reason: ${p.allError.split("\n")[0]}` };
  const parts = [`Blocked: withdraw(${fmt(p.liquid)} USDC) → LadderBreach (#3). The contract keeps ${fmt(p.reserve)} USDC for the upcoming rent.`];
  if (p.excessError === null) parts.push(`withdraw(${fmt(p.liquid - p.reserve)}), the excess only, would pass.`);
  else if (p.excessError) parts.push(`(withdraw of the excess also failed: ${p.excessError.split("\n")[0]})`);
  parts.push(sim);
  return { ok: p.excessError === undefined || p.excessError === null, message: parts.join(" ") };
}
