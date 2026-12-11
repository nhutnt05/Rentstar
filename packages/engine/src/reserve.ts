// Occurrences and required reserve, ported from RentstarVault (docs/02 §5.3, docs/03 §1).
import { applyBpsUp, EngineError, indexAmount, toUsdc } from "./math.js";

export const DAY = 86_400n;
export const YEAR = 365n * DAY;

export type ObligationStatus = "Active" | "Completed" | "Cancelled";

export interface Obligation {
  id: number;
  currency: string;
  amountLocal: bigint;
  localDecimals: number;
  firstDue: bigint;
  intervalSecs: bigint;
  count: number;
  paidCount: number;
  indexationBps: number;
  createdAt: bigint;
  /** Defaults to Active. Non-active obligations never count. */
  status?: ObligationStatus;
}

export interface PriceInfo {
  price: bigint;
  decimals: number;
  timestamp: bigint;
}

export type Prices = Record<string, PriceInfo>;

export interface Policy {
  horizonSecs: bigint;
  haircutBps: number;
  buffer: bigint;
  maxDeployBps: number;
  /** Contract floor (Config.min_haircut_bps); recommendedHaircutBps never goes below it. */
  minHaircutBps?: number;
}

export interface State {
  now: bigint;
  liquid: bigint;
  deployed: bigint;
  obligations: Obligation[];
  prices: Prices;
  policy: Policy;
}

export interface Occurrence {
  k: number;
  due: bigint;
  /** USDC for this occurrence at `price`, indexed, no haircut, rounded up. */
  usdc: bigint;
}

export const dueAt = (o: Obligation, k: number): bigint => o.firstDue + o.intervalSecs * BigInt(k);

/** Contract years elapsed at `due`, counted from the first due date (floor). */
export function contractYears(o: Obligation, due: bigint): number {
  const d = due > o.firstDue ? due - o.firstDue : 0n;
  return Number(d / YEAR);
}

export function occurrenceUsdc(o: Obligation, due: bigint, p: PriceInfo): bigint {
  const local = indexAmount(o.amountLocal, o.indexationBps, contractYears(o, due));
  return toUsdc(local, o.localDecimals, p.price, p.decimals);
}

export function priceFor(prices: Prices, currency: string): PriceInfo {
  const p = prices[currency];
  if (!p) throw new EngineError("PriceUnavailable");
  return p;
}

const isActive = (o: Obligation): boolean => (o.status ?? "Active") === "Active";

/**
 * Unpaid occurrences of `o` with `from <= due <= to`, in order. Use `from = 0n` to
 * include overdue ones (the reserve does). `price` is the price of `o.currency`.
 */
export function occurrences(o: Obligation, from: bigint, to: bigint, price: PriceInfo): Occurrence[] {
  const out: Occurrence[] = [];
  if (!isActive(o)) return out;
  for (let k = o.paidCount; k < o.count; k++) {
    const due = dueAt(o, k);
    if (due > to) break;
    if (due >= from) out.push({ k, due, usdc: occurrenceUsdc(o, due, price) });
  }
  return out;
}

/**
 * buffer + Σ apply_bps_up(occurrence usdc, haircut) over unpaid occurrences of active
 * obligations with due <= now + horizon (overdue included). Must equal vault.required_reserve().
 */
export function requiredReserve(state: State): bigint {
  const until = state.now + state.policy.horizonSecs;
  let sum = state.policy.buffer;
  for (const o of state.obligations) {
    if (!isActive(o) || o.paidCount >= o.count || dueAt(o, o.paidCount) > until) continue;
    const p = priceFor(state.prices, o.currency); // like the contract: price only if something is due
    for (const occ of occurrences(o, 0n, until, p)) sum += applyBpsUp(occ.usdc, state.policy.haircutBps);
  }
  return sum;
}
