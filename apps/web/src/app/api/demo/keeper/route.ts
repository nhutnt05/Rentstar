// POST /api/demo/keeper {vault?} — one keeper pass now (pay due rent, rebalance if short), keeper key.
// vault: main (default), TR or a visitor's sandbox vault (server/demo.ts demoVault).
import { demoKeeper } from "@rentstar/scripts/demo";
import { body, demoEnabled, demoVault, notFound } from "@/server/demo";
import { rateLimit } from "@/server/rateLimit";
import { errorResponse, json } from "@/server/json";

export async function POST(request: Request) {
  if (!demoEnabled()) return notFound();
  try {
    rateLimit(request, "demo");
    const b = await body(request);
    return json(await demoKeeper(demoVault(b.vault)));
  } catch (e) {
    return errorResponse(e);
  }
}
