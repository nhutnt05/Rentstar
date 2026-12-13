// POST /api/passkey/fund {owner} — DEMO_MODE only: DEMO_TOPUP (5) test USDC from the relayer's float to a new
// passkey smart account, once per account (testnet, labelled in the UI). Returns {hash, status}.
import { connection } from "next/server";
import { DEMO_TOPUP } from "@/lib/passkeyConfig";
import { body, demoEnabled, notFound } from "@/server/demo";
import { errorResponse, json } from "@/server/json";
import { demoTopUp } from "@/server/sponsor";
import { BadRequest } from "@/server/vault";

export async function POST(request: Request) {
  await connection();
  if (!demoEnabled()) return notFound();
  try {
    const b = await body(request);
    if (typeof b.owner !== "string") throw new BadRequest("body must be {owner}");
    return json(await demoTopUp(b.owner, DEMO_TOPUP));
  } catch (e) {
    return errorResponse(e);
  }
}
