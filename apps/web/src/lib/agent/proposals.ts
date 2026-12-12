// Agent proposals (docs/03 §4): built deterministically from the engine, never by the LLM.
// safe = recommended haircut + deploy the investable surplus; conservative = haircut +2 pp, deploy half;
// greedy (demo only) = floors + exposure to max_deploy → the engine predicts the contract's revert.
import {
  BPS,
  investable,
  recommendedHaircutBps,
  requiredReserve,
  runway,
  type State,
} from "@rentstar/engine";

export type ProposalKind = "safe" | "conservative" | "greedy";
export const KINDS: ProposalKind[] = ["safe", "conservative", "greedy"];

/** Same fields as the vault's AgentParams (docs/02 §5.2); adapter null = no recall/deploy. */
export interface AgentParams {
  horizonSecs: bigint;
  haircutBps: number;
  deployAdapter: string | null;
  deployAmount: bigint;
  recallAdapter: string | null;
  recallAmount: bigint;
}

/** Contract errors agent_execute can hit, in the order the vault checks them. */
export type RevertReason =
  | "BelowFloor"
  | "AdapterNotAllowed"
  | "InvalidAmount"
  | "AdapterPaused"
  | "InsufficientLiquidity"
  | "BreakerOn"
  | "YieldDisabled"
  | "StalePrice"
  | "ExposureLimit"
  | "LadderBreach";

export interface AgentContext {
  state: State;
  /** Config floors (agent params below them → BelowFloor). */
  minHorizonSecs: bigint;
  minHaircutBps: number;
  /** Allow-listed adapters; the first one is used for deploy/recall. */
  adapters: string[];
  breaker: boolean;
  yieldEnabled: boolean;
  /** null when unknown (treated as not paused). */
  poolPaused: boolean | null;
  stalePrices: string[];
}

export interface Outcome {
  liquid: bigint;
  deployed: bigint;
  required: bigint;
  runwayDays: number;
}

export interface Proposal {
  /**
   * kind + hash of the params: what the owner approves. Not the vault clock (it moves every ledger);
   * approve rebuilds the proposals from the live state and executes only if the same params come out.
   */
  id: string;
  kind: ProposalKind;
  params: AgentParams;
  before: Outcome;
  /** Engine prediction after the call (meaningless when expectedRevert). */
  after: Outcome;
  expectedRevert: boolean;
  revertReason: RevertReason | null;
  /** Same policy, nothing to move. */
  noop: boolean;
}

const pct = (x: bigint, bps: number) => (x * BigInt(bps)) / BPS;

/**
 * Greedy stops 1 USDC below the exposure cap: pool interest accrues every ledger, so a deploy sized to
 * exactly max_deploy_bps of total would fail ExposureLimit (checked first) seconds later instead of
 * the ladder check the demo is about (found in the Day 8 rehearsal).
 */
export const GREEDY_MARGIN = 10_000_000n;

function outcome(st: State): Outcome {
  return { liquid: st.liquid, deployed: st.deployed, required: requiredReserve(st), runwayDays: runway(st).days };
}

function withPolicy(st: State, horizonSecs: bigint, haircutBps: number): State {
  return { ...st, policy: { ...st.policy, horizonSecs, haircutBps } };
}

/** State after agent_execute succeeds (policy stored, recall, then deploy). */
export function applyParams(st: State, p: AgentParams): State {
  const recall = p.recallAdapter ? p.recallAmount : 0n;
  const deploy = p.deployAdapter ? p.deployAmount : 0n;
  return {
    ...withPolicy(st, p.horizonSecs, p.haircutBps),
    liquid: st.liquid + recall - deploy,
    deployed: st.deployed - recall + deploy,
  };
}

/** First error the vault would raise for agent_execute(p), mirroring its check order; null = accepted. */
export function predictRevert(ctx: AgentContext, p: AgentParams): RevertReason | null {
  const st = ctx.state;
  if (p.horizonSecs < ctx.minHorizonSecs || p.haircutBps < ctx.minHaircutBps) return "BelowFloor";
  for (const a of [p.recallAdapter, p.deployAdapter]) if (a && !ctx.adapters.includes(a)) return "AdapterNotAllowed";
  let liquid = st.liquid;
  let deployed = st.deployed;
  if (p.recallAdapter) {
    if (p.recallAmount <= 0n) return "InvalidAmount";
    if (ctx.poolPaused) return "AdapterPaused";
    if (p.recallAmount > deployed) return "InsufficientLiquidity";
    liquid += p.recallAmount;
    deployed -= p.recallAmount;
  }
  if (p.deployAdapter) {
    if (p.deployAmount <= 0n) return "InvalidAmount";
    if (ctx.breaker) return "BreakerOn";
    if (!ctx.yieldEnabled) return "YieldDisabled";
    if (ctx.poolPaused) return "AdapterPaused";
    if (ctx.stalePrices.length > 0) return "StalePrice";
    const total = liquid + deployed;
    if ((deployed + p.deployAmount) * BPS > total * BigInt(st.policy.maxDeployBps)) return "ExposureLimit";
  }
  const after = applyParams(st, p);
  if (after.liquid < requiredReserve(after)) return "LadderBreach";
  return null;
}

/** Recall needed so liquid covers the reserve under `st`'s policy: gap + 1% (like rebalance), capped at deployed. */
function recallFor(st: State): bigint {
  const gap = requiredReserve(st) - st.liquid;
  if (gap <= 0n || st.deployed === 0n) return 0n;
  const want = (gap * 10_100n + BPS - 1n) / BPS;
  return want < st.deployed ? want : st.deployed;
}

function params(ctx: AgentContext, kind: ProposalKind): AgentParams {
  const st = ctx.state;
  const adapter = ctx.adapters[0] ?? null;
  const none = { deployAdapter: null, deployAmount: 0n, recallAdapter: null, recallAmount: 0n };
  if (kind === "greedy") {
    // Floors everywhere and exposure up to max_deploy_bps of total assets − GREEDY_MARGIN.
    const total = st.liquid + st.deployed;
    const amount = pct(total, st.policy.maxDeployBps) - st.deployed - GREEDY_MARGIN;
    return {
      horizonSecs: ctx.minHorizonSecs,
      haircutBps: ctx.minHaircutBps,
      ...none,
      ...(adapter && amount > 0n ? { deployAdapter: adapter, deployAmount: amount } : {}),
    };
  }
  const rec = recommendedHaircutBps(st);
  const haircutBps = Math.max(kind === "safe" ? rec : rec + 200, ctx.minHaircutBps);
  const horizonSecs = st.policy.horizonSecs > ctx.minHorizonSecs ? st.policy.horizonSecs : ctx.minHorizonSecs;
  const next = withPolicy(st, horizonSecs, haircutBps);
  if (!adapter) return { horizonSecs, haircutBps, ...none };
  const recall = recallFor(next);
  if (recall > 0n) return { horizonSecs, haircutBps, ...none, recallAdapter: adapter, recallAmount: recall };
  const inv = investable(next);
  const deploy = kind === "safe" ? inv : inv / 2n;
  // Deploying needs the pool open, the breaker off, yield on and fresh prices; otherwise only set the policy.
  const canDeploy = !ctx.breaker && ctx.yieldEnabled && !ctx.poolPaused && ctx.stalePrices.length === 0;
  return deploy > 0n && canDeploy
    ? { horizonSecs, haircutBps, ...none, deployAdapter: adapter, deployAmount: deploy }
    : { horizonSecs, haircutBps, ...none };
}

/** FNV-1a 32-bit, hex: a stable short id (not a security boundary). */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const big = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

export function buildProposal(ctx: AgentContext, kind: ProposalKind): Proposal {
  const st = ctx.state;
  const p = params(ctx, kind);
  const revertReason = predictRevert(ctx, p);
  const noop =
    p.horizonSecs === st.policy.horizonSecs && p.haircutBps === st.policy.haircutBps && !p.deployAdapter && !p.recallAdapter;
  return {
    id: `${kind}-${fnv1a(JSON.stringify(p, big))}`,
    kind,
    params: p,
    before: outcome(st),
    after: outcome(applyParams(st, p)),
    expectedRevert: revertReason !== null,
    revertReason,
    noop,
  };
}

export const buildProposals = (ctx: AgentContext): Proposal[] => KINDS.map((k) => buildProposal(ctx, k));
