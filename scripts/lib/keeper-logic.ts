// Pure keeper helpers (unit-tested): due check, contract-error classification, retry with backoff.

export interface ObligationLike {
  id: number;
  first_due: bigint;
  interval_secs: bigint;
  count: number;
  paid_count: number;
  status: { tag: string } | string;
}

const tag = (s: ObligationLike["status"]): string => (typeof s === "string" ? s : s.tag);

/** Due date of the next unpaid occurrence, or null if none (not Active / all paid). */
export function nextDue(o: ObligationLike): bigint | null {
  if (tag(o.status) !== "Active" || o.paid_count >= o.count) return null;
  return o.first_due + o.interval_secs * BigInt(o.paid_count);
}

/** pay() accepts when due − pay_lead ≤ now (docs/02 §5.4). */
export function isPayable(o: ObligationLike, now: bigint, payLead: bigint): boolean {
  const due = nextDue(o);
  return due !== null && due - payLead <= now;
}

// Contract error codes (shared::Error) the keeper reacts to.
export const NOT_DUE = 12;
export const ALREADY_COMPLETED = 13;

export type ErrorClass = { kind: "noop"; code: number } | { kind: "contract"; code: number } | { kind: "transient" };

/**
 * Simulation/submit failure → what to do:
 * NotDue / AlreadyCompleted → no-op (someone else paid, or clocks differ);
 * any other contract error is deterministic → log, do not retry;
 * anything else (RPC, network, timeout) → retry.
 */
export function classifyError(message: string): ErrorClass {
  const m = /Error\(Contract, #(\d+)\)/.exec(message);
  if (!m) return { kind: "transient" };
  const code = Number(m[1]);
  return code === NOT_DUE || code === ALREADY_COMPLETED ? { kind: "noop", code } : { kind: "contract", code };
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Runs fn; on a transient error retries up to `attempts` times total, waiting base·2^i ms. */
export async function withRetry<T>(
  fn: () => Promise<T>,
  { attempts = 3, baseMs = 1000, wait = sleep }: { attempts?: number; baseMs?: number; wait?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const transient = classifyError(String((e as Error)?.message ?? e)).kind === "transient";
      if (!transient || i + 1 >= attempts) throw e;
      await wait(baseMs * 2 ** i);
    }
  }
}

/** TTL heartbeat (Day 10): rebalance's no-op path extends the vault's TTL, but only when sent. */
export const HEARTBEAT_SECS_DEFAULT = 86_400;

/** Last successful rebalance of `vault` in the keeper's JSONL log (ms since epoch), or null. */
export function lastRebalanceMs(logLines: string[], vault: string): number | null {
  for (let i = logLines.length - 1; i >= 0; i--) {
    try {
      const e = JSON.parse(logLines[i]!) as { ts?: string; vault?: string; action?: string; result?: string };
      if (e.vault === vault && e.action === "rebalance" && e.result === "ok" && e.ts) return Date.parse(e.ts);
    } catch {
      // skip a partial or foreign line
    }
  }
  return null;
}

/** Send a rebalance now: the ladder is short, or no rebalance went out for `everySecs`. */
export function rebalanceReason(liquid: bigint, required: bigint, lastMs: number | null, nowMs: number, everySecs: number): "short" | "heartbeat" | null {
  if (liquid < required) return "short";
  if (lastMs === null || nowMs - lastMs >= everySecs * 1000) return "heartbeat";
  return null;
}
