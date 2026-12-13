// In-memory, per-client rate limits for the routes that spend server keys (sponsor, faucet, vault
// creation, demo actions). One process (the demo server), so a Map is enough; it resets on restart.
// Not a security boundary on its own: every route keeps its own allow-list checks.
import "server-only";
import { BadRequest } from "./vault";

export class TooManyRequests extends BadRequest {
  constructor(readonly retryAfterSecs: number, what: string) {
    super(`Too many ${what} from this network. Try again in ${retryAfterSecs < 60 ? `${retryAfterSecs} s` : `${Math.ceil(retryAfterSecs / 60)} min`}.`);
  }
}

/** Limits per bucket: at most `max` calls per `windowSecs` for one client. */
export const LIMITS = {
  vault: { max: 3, windowSecs: 3600, what: "vault creations" },
  fund: { max: 3, windowSecs: 3600, what: "test-USDC requests" },
  xlm: { max: 3, windowSecs: 3600, what: "test-XLM requests" },
  sponsor: { max: 40, windowSecs: 600, what: "sponsored transactions" },
  demo: { max: 30, windowSecs: 600, what: "demo actions" },
  shock: { max: 6, windowSecs: 600, what: "price shocks" },
} as const;
export type Bucket = keyof typeof LIMITS;

const hits = new Map<string, number[]>();

/** Pure core (tested): records a hit at `nowMs` unless over the limit; returns seconds to wait (0 = allowed). */
export function hit(store: Map<string, number[]>, key: string, max: number, windowSecs: number, nowMs: number): number {
  const from = nowMs - windowSecs * 1000;
  const recent = (store.get(key) ?? []).filter((t) => t > from);
  if (recent.length >= max) {
    store.set(key, recent);
    return Math.max(1, Math.ceil((recent[0] + windowSecs * 1000 - nowMs) / 1000));
  }
  recent.push(nowMs);
  store.set(key, recent);
  return 0;
}

/** Client key: first X-Forwarded-For hop (set by the host's proxy), else X-Real-IP, else "local". */
export function clientKey(request: Request): string {
  const xff = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || request.headers.get("x-real-ip")?.trim() || "local";
}

/** Throws TooManyRequests (HTTP 429 via errorResponse) when the client is over the bucket's limit. */
export function rateLimit(request: Request, bucket: Bucket): void {
  const l = LIMITS[bucket];
  const wait = hit(hits, `${bucket}:${clientKey(request)}`, l.max, l.windowSecs, Date.now());
  if (wait > 0) throw new TooManyRequests(wait, l.what);
}
