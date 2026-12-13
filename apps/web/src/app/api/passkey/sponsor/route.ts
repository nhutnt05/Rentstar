// POST /api/passkey/sponsor  {func, auth[]} — fee sponsoring for passkey smart accounts. Speaks the
// relayer protocol smart-account-kit's RelayerClient uses (dist/relayer.js: body `{func, auth}`,
// success = HTTP 2xx with `success: true` and `hash`), so the kit is configured with
// `relayerUrl: <origin>/api/passkey/sponsor`. The RELAYER key is source and fee payer
// (server/sponsor.ts allow-list).
import { connection } from "next/server";
import { body } from "@/server/demo";
import { rateLimit, TooManyRequests } from "@/server/rateLimit";
import { json } from "@/server/json";
import { sponsor } from "@/server/sponsor";
import { BadRequest } from "@/server/vault";

export async function POST(request: Request) {
  await connection();
  try {
    rateLimit(request, "sponsor");
    const b = await body(request);
    if (typeof b.func !== "string" || !Array.isArray(b.auth) || !b.auth.every((a) => typeof a === "string") || b.auth.length > 8) {
      throw new BadRequest("body must be {func: base64 HostFunction, auth: base64 SorobanAuthorizationEntry[] (≤ 8)}");
    }
    const r = await sponsor(b.func, b.auth as string[]);
    if (r.status !== "SUCCESS") return json({ success: false, error: "ONCHAIN_FAILED", message: `transaction failed on-chain (${r.hash})`, hash: r.hash }, { status: 400 });
    return json({ success: true, ...r });
  } catch (e) {
    if (e instanceof TooManyRequests) return json({ success: false, error: "RATE_LIMITED", message: e.message }, { status: 429 });
    const bad = e instanceof BadRequest;
    if (!bad) console.error(e);
    const msg = (e as Error).message ?? String(e);
    return json({ success: false, error: bad ? "INVALID_PARAMS" : "SIMULATION_FAILED", message: msg.split("\n")[0] }, { status: bad ? 400 : 502 });
  }
}
