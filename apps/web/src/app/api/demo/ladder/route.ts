// POST /api/demo/ladder {vault?} — judge tour: simulate the owner's withdraw() of everything liquid
// (contract must answer LadderBreach #3) and of the excess only. No key, nothing signed or sent.
import { demoLadderCheck } from "@rentstar/scripts/demo";
import { body, demoEnabled, demoVault, notFound } from "@/server/demo";
import { rateLimit } from "@/server/rateLimit";
import { errorResponse, json } from "@/server/json";

export async function POST(request: Request) {
  if (!demoEnabled()) return notFound();
  try {
    rateLimit(request, "demo");
    const b = await body(request);
    return json(await demoLadderCheck(demoVault(b.vault)));
  } catch (e) {
    return errorResponse(e);
  }
}
