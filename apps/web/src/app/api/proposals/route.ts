// GET /api/proposals?vault=&lang=en|es|tr — agent proposals safe / conservative / greedy from the engine,
// each with an explanation (LLM behind the number guard, else template). docs/03 §4, §5.
import { connection, type NextRequest } from "next/server";
import { recommendedHaircutBps } from "@rentstar/engine";
import { poolPaused } from "@rentstar/scripts/demo";
import { explainInput, LANGS, type Lang } from "@/lib/agent/explain";
import { buildProposals, type AgentContext } from "@/lib/agent/proposals";
import { errorResponse, json } from "@/server/json";
import { explain, llmInfo } from "@/server/llm";
import { BadRequest, deployments, readVault, resolveVault } from "@/server/vault";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const q = request.nextUrl.searchParams;
    const lang = (q.get("lang") ?? "en") as Lang;
    if (!LANGS.includes(lang)) throw new BadRequest(`lang must be one of ${LANGS.join(", ")}`);
    const vault = resolveVault(q.get("vault"));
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
    const rec = recommendedHaircutBps(snap.state);
    const proposals = buildProposals(ctx);
    const explained = await Promise.all(
      proposals.map(async (p) => ({ ...p, explanation: await explain(explainInput(snap.state, rec, p), lang) })),
    );
    return json({
      vault,
      now: snap.state.now,
      lang,
      llm: llmInfo(),
      agent: snap.config.agent ?? null,
      recommendedHaircutBps: rec,
      proposals: explained,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
