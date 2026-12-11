// Cash ladder, runway, investable and stress scenarios (docs/03 §1). Pure integer functions.
import { applyBpsUp, BPS, indexAmount } from "./math.js";
import {
  contractYears,
  DAY,
  dueAt,
  occurrences,
  priceFor,
  requiredReserve,
  type Obligation,
  type PriceInfo,
  type State,
} from "./reserve.js";

export type CoveredBy = "liquid" | "deployed" | "short";

export interface LadderRow {
  id: number;
  k: number;
  due: bigint;
  /** Local amount after indexation (minor units). */
  local: bigint;
  /** USDC to pay at the current price, no haircut (what pay() sends). */
  usdc: bigint;
  /** `usdc` with the haircut (what the reserve holds while inside the horizon). */
  reserve: bigint;
  /** Running Σ usdc in due order, this row included. */
  cumulative: bigint;
  /** Paid from liquid first, then by recalling deployed funds; else short. */
  coveredBy: CoveredBy;
  inHorizon: boolean;
}

export interface LadderOptions {
  /** Deployed funds cannot be recalled before this time (stress scenario 3). */
  deployedLockedUntil?: bigint;
}

const isActive = (o: Obligation): boolean => (o.status ?? "Active") === "Active";
const FOREVER = (1n << 63n) - 1n;

/**
 * Unpaid occurrences of active obligations with due <= now + days·DAY (overdue included),
 * sorted by due (then id, k), with cumulative USDC and coverage.
 */
export function ladder(state: State, days: number | bigint, opts: LadderOptions = {}): LadderRow[] {
  const until = typeof days === "bigint" ? days : state.now + BigInt(days) * DAY;
  return buildLadder(state, until, opts);
}

function buildLadder(state: State, until: bigint, opts: LadderOptions): LadderRow[] {
  const horizonEnd = state.now + state.policy.horizonSecs;
  const rows: Omit<LadderRow, "cumulative" | "coveredBy">[] = [];
  for (const o of state.obligations) {
    if (!isActive(o) || o.paidCount >= o.count || dueAt(o, o.paidCount) > until) continue;
    const p = priceFor(state.prices, o.currency);
    for (const occ of occurrences(o, 0n, until, p)) {
      rows.push({
        id: o.id,
        k: occ.k,
        due: occ.due,
        local: indexAmount(o.amountLocal, o.indexationBps, contractYears(o, occ.due)),
        usdc: occ.usdc,
        reserve: applyBpsUp(occ.usdc, state.policy.haircutBps),
        inHorizon: occ.due <= horizonEnd,
      });
    }
  }
  rows.sort((a, b) => (a.due !== b.due ? (a.due < b.due ? -1 : 1) : a.id - b.id || a.k - b.k));
  const lockedUntil = opts.deployedLockedUntil ?? 0n;
  let cumulative = 0n;
  return rows.map((r) => {
    cumulative += r.usdc;
    const recallable = r.due >= lockedUntil ? state.deployed : 0n;
    const coveredBy: CoveredBy =
      cumulative <= state.liquid ? "liquid" : cumulative <= state.liquid + recallable ? "deployed" : "short";
    return { ...r, cumulative, coveredBy };
  });
}

export interface Runway {
  /** Whole days from now to the first short payment; if none, to the last scheduled payment. */
  days: number;
  firstShortDue?: bigint;
}

/** How long the vault pays every scheduled occurrence (current prices, liquid then deployed). */
export function runway(state: State, opts: LadderOptions = {}): Runway {
  const rows = buildLadder(state, FOREVER, opts);
  const short = rows.find((r) => r.coveredBy === "short");
  const end = short?.due ?? rows.at(-1)?.due ?? state.now;
  const days = Number((end > state.now ? end - state.now : 0n) / DAY);
  return short ? { days, firstShortDue: short.due } : { days };
}

/**
 * Largest amount deploy_excess would accept: min(liquid − required, exposure headroom),
 * where exposure requires (deployed + a)·10_000 <= total·maxDeployBps. Never negative.
 */
export function investable(state: State): bigint {
  const excess = state.liquid - requiredReserve(state);
  const total = state.liquid + state.deployed;
  const headroom = (total * BigInt(state.policy.maxDeployBps)) / BPS - state.deployed;
  const a = excess < headroom ? excess : headroom;
  return a > 0n ? a : 0n;
}

// ---------- stress (docs/03 §1, scenarios 1–4) ----------

export type ScenarioId = 1 | 2 | 3 | 4;

export const SCENARIOS: Record<ScenarioId, string> = {
  1: "Local currency +12% (strengthens)",
  2: "Local currency −20% (devaluation)",
  3: "Yield pool locked 14 days",
  4: "Rent indexed +31.13% next year (TR)",
};

export const LOCK_SECS = 14n * DAY;

export interface StressResult {
  scenario: ScenarioId;
  name: string;
  requiredReserve: bigint;
  /** USDC to top up after recalling what can be recalled (like rebalance → TopUpRequired). */
  shortfall: bigint;
  runwayDays: number;
  firstShortDue?: bigint;
  recommendedHaircutBps: number;
}

/** Same rounding as MockSep40Oracle.shock: floor(price × (10_000 + bps) / 10_000). */
export const shockPrice = (p: PriceInfo, bps: number): PriceInfo => ({
  ...p,
  price: (p.price * (BPS + BigInt(bps))) / BPS,
});

function shockAll(state: State, bps: number): State {
  const prices = Object.fromEntries(Object.entries(state.prices).map(([c, p]) => [c, shockPrice(p, bps)]));
  return { ...state, prices };
}

/** The state as the scenario sees it, plus whether deployed funds are locked. */
function scenarioState(state: State, s: ScenarioId): { st: State; opts: LadderOptions } {
  switch (s) {
    case 1:
      return { st: shockAll(state, 1200), opts: {} };
    case 2:
      return { st: shockAll(state, -2000), opts: {} };
    case 3:
      return { st: state, opts: { deployedLockedUntil: state.now + LOCK_SECS } };
    case 4:
      return { st: { ...state, obligations: state.obligations.map((o) => ({ ...o, indexationBps: 3113 })) }, opts: {} };
  }
}

/** Σ usdc (no haircut) of unpaid occurrences due <= until. */
function dueSum(state: State, until: bigint): bigint {
  return buildLadder(state, until, {}).reduce((a, r) => a + r.usdc, 0n);
}

/** Smallest bps h (rounded up) with base·(1 + h/10_000) >= target. */
function neededBps(base: bigint, target: bigint): number {
  if (target <= base) return 0;
  if (base === 0n) return Number(BPS);
  return Number(((target - base) * BPS + base - 1n) / base);
}

/**
 * ceil(max over scenarios 1 and 3 of the haircut that keeps the reserve sufficient),
 * clamped to >= policy.minHaircutBps.
 * 1: payments in the horizon at +12% prices vs at current prices.
 * 3: payments due during the 14-day lock vs payments in the horizon (0 when H >= 14 days).
 */
export function recommendedHaircutBps(state: State): number {
  const horizonEnd = state.now + state.policy.horizonSecs;
  const base = dueSum(state, horizonEnd);
  const s1 = neededBps(base, dueSum(shockAll(state, 1200), horizonEnd));
  const s3 = neededBps(base, dueSum(state, state.now + LOCK_SECS));
  return Math.max(s1, s3, state.policy.minHaircutBps ?? 0);
}

export function stress(state: State, scenario: ScenarioId): StressResult {
  const { st, opts } = scenarioState(state, scenario);
  const required = requiredReserve(st);
  const recallable = opts.deployedLockedUntil !== undefined ? 0n : st.deployed;
  const gap = required - st.liquid - recallable;
  const r = runway(st, opts);
  return {
    scenario,
    name: SCENARIOS[scenario],
    requiredReserve: required,
    shortfall: gap > 0n ? gap : 0n,
    runwayDays: r.days,
    ...(r.firstShortDue !== undefined ? { firstShortDue: r.firstShortDue } : {}),
    recommendedHaircutBps: recommendedHaircutBps(state),
  };
}
