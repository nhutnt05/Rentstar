// POST /api/sandbox/xlm {account: G…} — DEMO_MODE only: Friendbot test XLM for a new Freighter account
// (testnet; the server holds no key for this). Returns {ok, created}. Rate-limited per client.
import { connection } from "next/server";
import { body, demoEnabled, notFound } from "@/server/demo";
import { errorResponse, json } from "@/server/json";
import { rateLimit } from "@/server/rateLimit";
import { friendbot } from "@/server/sponsor";
import { BadRequest } from "@/server/vault";

export async function POST(request: Request) {
  await connection();
  if (!demoEnabled()) return notFound();
  try {
    rateLimit(request, "xlm");
    const b = await body(request);
    if (typeof b.account !== "string") throw new BadRequest("body must be {account}");
    return json(await friendbot(b.account));
  } catch (e) {
    return errorResponse(e);
  }
}
