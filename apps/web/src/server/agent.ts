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
