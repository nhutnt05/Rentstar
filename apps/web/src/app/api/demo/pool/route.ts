// POST /api/demo/pool {paused: boolean} — pause / unpause the mock yield pool, relayer key (pool admin).
import { demoPool } from "@rentstar/scripts/demo";
import { body, demoEnabled, notFound } from "@/server/demo";
import { rateLimit } from "@/server/rateLimit";
import { errorResponse, json } from "@/server/json";
import { BadRequest } from "@/server/vault";

export async function POST(request: Request) {
  if (!demoEnabled()) return notFound();
  try {
    rateLimit(request, "demo");
    const { paused } = await body(request);
    if (typeof paused !== "boolean") throw new BadRequest("paused must be true or false");
    return json(await demoPool(paused));
  } catch (e) {
    return errorResponse(e);
  }
}
