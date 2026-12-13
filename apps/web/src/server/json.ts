import "server-only";
import { TooManyRequests } from "./rateLimit";
import { BadRequest, contractError } from "./vault";

/** JSON with bigint as decimal strings (money stays exact; parse with BigInt on the client). */
export function json(data: unknown, init?: ResponseInit): Response {
  const body = JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  return new Response(body, { ...init, headers: { "content-type": "application/json; charset=utf-8", ...init?.headers } });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof TooManyRequests) return json({ error: e.message }, { status: 429, headers: { "retry-after": String(e.retryAfterSecs) } });
  if (e instanceof BadRequest) return json({ error: e.message }, { status: 400 });
  console.error(e);
  return json({ error: contractError(e) }, { status: 502 });
}
