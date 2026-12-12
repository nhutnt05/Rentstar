import "server-only";
// Live inputs of the agent (docs/03 §4): vault snapshot → AgentContext → proposals.
import { recommendedHaircutBps } from "@rentstar/engine";
import { poolPaused } from "@rentstar/scripts/demo";
import type { AgentParamsArg } from "@rentstar/scripts/agent";
import { buildProposals, type AgentContext, type AgentParams, type Proposal } from "@/lib/agent/proposals";
import { deployments, readVault, type VaultSnapshot } from "./vault";

export async function agentInputs(vault: string): Promise<{ snap: VaultSnapshot; ctx: AgentContext; recommended: number; proposals: Proposal[] }> {
  const snap = await readVault(vault);
  // Pause state is read for the demo pool only (other adapters: unknown → treated as open).
  const pool = snap.adapters[0];
  const paused = pool && pool === deployments().contracts.mockYield ? await poolPaused().catch(() => null) : null;
  const ctx: AgentContext = {
    state: snap.state,
    minHorizonSecs: snap.config.min_horizon_secs,
    minHaircutBps: snap.config.min_haircut_bps,
    adapters: snap.adapters,
    breaker: snap.breaker,
    yieldEnabled: snap.config.yield_enabled,
    poolPaused: paused,
    stalePrices: snap.stalePrices,
  };
  return { snap, ctx, recommended: recommendedHaircutBps(snap.state), proposals: buildProposals(ctx) };
}

/** Engine params → the bindings' AgentParams (None = undefined). */
export const toContractParams = (p: AgentParams): AgentParamsArg => ({
  horizon_secs: p.horizonSecs,
  haircut_bps: p.haircutBps,
  deploy_adapter: p.deployAdapter ?? undefined,
  deploy_amount: p.deployAmount,
  recall_adapter: p.recallAdapter ?? undefined,
  recall_amount: p.recallAmount,
});

// ---------- proposal store (docs/03 §4 step 5: "API stores proposal") ----------
// The owner approves what they saw: GET /api/proposals stores each proposal; approve executes the
// stored params. Rebuilding instead does not work once funds are in yield: interest changes the
// numbers every ledger (Day 8 rehearsal). In-process, 15 minutes; a restart means "refresh".
const STORE_TTL_MS = 15 * 60_000;
const STORE_MAX = 300;
const store = new Map<string, { vault: string; proposal: Proposal; at: number }>();

export function rememberProposals(vault: string, proposals: Proposal[]): void {
  const at = Date.now();
  for (const p of proposals) {
    store.delete(`${vault}|${p.id}`);
    store.set(`${vault}|${p.id}`, { vault, proposal: p, at });
  }
  while (store.size > STORE_MAX) store.delete(store.keys().next().value!);
}

export function storedProposal(vault: string, id: string): Proposal | null {
  const hit = store.get(`${vault}|${id}`);
  if (!hit || Date.now() - hit.at > STORE_TTL_MS) return null;
  return hit.proposal;
}
