// POST /api/passkey/fund {owner} — DEMO_MODE only: DEMO_TOPUP (5) test USDC from the relayer's float to a
// sandbox owner (passkey smart account, or a G-account with a USDC trustline), once per account
// (testnet, labelled in the UI). Returns {hash, status}. Rate-limited per client.
import { connection } from "next/server";
import { DEMO_TOPUP } from "@/lib/passkeyConfig";
import { body, demoEnabled, notFound } from "@/server/demo";
import { rateLimit } from "@/server/rateLimit";
import { errorResponse, json } from "@/server/json";
import { demoTopUp } from "@/server/sponsor";
import { BadRequest } from "@/server/vault";

export async function POST(request: Request) {
  await connection();
  if (!demoEnabled()) return notFound();
  try {
    rateLimit(request, "fund");
    const b = await body(request);
    if (typeof b.owner !== "string") throw new BadRequest("body must be {owner}");
    return json(await demoTopUp(b.owner, DEMO_TOPUP));
  } catch (e) {
    return errorResponse(e);
  }
}
