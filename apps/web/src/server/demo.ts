import "server-only";
import { isSandboxVault } from "./sponsor";
import { BadRequest, deployments } from "./vault";

/** Demo routes exist only when DEMO_MODE=true (docs/04 /demo). Otherwise: 404, like the /demo page. */
export const demoEnabled = (): boolean => process.env.DEMO_MODE === "true";

export const notFound = (): Response => new Response("Not found", { status: 404 });

/** JSON body or {} ; BadRequest on invalid JSON. */
export async function body(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const v: unknown = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw new BadRequest("body must be a JSON object");
}

export function intIn(v: unknown, name: string, min: number, max: number, fallback?: number): number {
  if (v === undefined && fallback !== undefined) return fallback;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new BadRequest(`${name} must be an integer in [${min}, ${max}]`);
  }
  return v;
}

/**
 * Vault a demo time / keeper action may target: the seeded main vault (default), the Türkiye-mode
 * vault, or a sandbox vault created by /api/passkey/vault for a visitor. Anything else: 400.
 */
export function demoVault(v: unknown): string {
  const d = deployments();
  if (v === undefined || v === null || v === "") return d.contracts.vault;
  if (typeof v !== "string") throw new BadRequest("vault must be a contract address");
  if (v === d.contracts.vault || v === d.trVault?.vault || isSandboxVault(v)) return v;
  throw new BadRequest("demo actions run only on the demo vaults or a sandbox vault created here");
}
