// POST /api/demo/keeper — one keeper pass now (pay due rent, rebalance if short), keeper key.
import { demoKeeper } from "@rentstar/scripts/demo";
import { demoEnabled, notFound } from "@/server/demo";
import { errorResponse, json } from "@/server/json";

export async function POST() {
  if (!demoEnabled()) return notFound();
  try {
    return json(await demoKeeper());
  } catch (e) {
    return errorResponse(e);
  }
}
