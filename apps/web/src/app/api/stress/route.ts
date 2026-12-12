// GET /api/stress?vault= — engine stress scenarios 1–4 on the live vault state (docs/03 §1, §5).
import { connection, type NextRequest } from "next/server";
import { recommendedHaircutBps, stress, type ScenarioId } from "@rentstar/engine";
import { errorResponse, json } from "@/server/json";
import { readVault, resolveVault } from "@/server/vault";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const vault = resolveVault(request.nextUrl.searchParams.get("vault"));
    const { state } = await readVault(vault);
    return json({
      vault,
      now: state.now,
      currentHaircutBps: state.policy.haircutBps,
      recommendedHaircutBps: recommendedHaircutBps(state),
      scenarios: ([1, 2, 3, 4] as ScenarioId[]).map((s) => stress(state, s)),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
