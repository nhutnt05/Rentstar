// POST /api/demo/shock {currency?: "CLP", bps?: 1200} — mock oracle shock, signed by the relayer key.
import { demoShock } from "@rentstar/scripts/demo";
import { body, demoEnabled, intIn, notFound } from "@/server/demo";
import { rateLimit } from "@/server/rateLimit";
import { errorResponse, json } from "@/server/json";
import { BadRequest } from "@/server/vault";

export async function POST(request: Request) {
  if (!demoEnabled()) return notFound();
  try {
    rateLimit(request, "shock");
    const b = await body(request);
    const currency = b.currency ?? "CLP";
    if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) throw new BadRequest("currency must be a 3-letter code");
    const bps = intIn(b.bps, "bps", -5000, 5000, 1200);
    return json(await demoShock(currency, bps));
  } catch (e) {
    return errorResponse(e);
  }
}
