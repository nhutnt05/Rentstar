// GET /api/proposals?vault=&lang=en|es|tr — agent proposals safe / conservative / greedy from the engine,
// each with an explanation (LLM behind the number guard, else template). docs/03 §4, §5.
import { connection, type NextRequest } from "next/server";
import { explainInput, LANGS, type Lang } from "@/lib/agent/explain";
import { agentInputs, rememberProposals } from "@/server/agent";
import { errorResponse, json } from "@/server/json";
import { explain, llmInfo } from "@/server/llm";
import { BadRequest, resolveVault } from "@/server/vault";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const q = request.nextUrl.searchParams;
    const lang = (q.get("lang") ?? "en") as Lang;
    if (!LANGS.includes(lang)) throw new BadRequest(`lang must be one of ${LANGS.join(", ")}`);
    const vault = resolveVault(q.get("vault"));
    const { snap, recommended, proposals } = await agentInputs(vault);
    rememberProposals(vault, proposals);
    const explained = await Promise.all(
      proposals.map(async (p) => ({ ...p, explanation: await explain(explainInput(snap.state, recommended, p), lang) })),
    );
    return json({
      vault,
      now: snap.state.now,
      lang,
      llm: llmInfo(),
      owner: snap.config.owner,
      agent: snap.config.agent ?? null,
      recommendedHaircutBps: recommended,
      proposals: explained,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
