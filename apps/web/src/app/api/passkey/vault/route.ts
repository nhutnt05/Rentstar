// Sandbox vaults (docs/10 §7). Owner = passkey smart account (C…) or Freighter account (G…).
// GET  /api/passkey/vault?owner=  — {vault|null, funded|null, relayer, keeper, usdc}: the vault
// created for this owner, the relayer (simulation source for sponsored calls), the keeper (demo
// clock operator), the owner's USDC balance (null = no trustline / unreadable) and whether a G-owner
// exists on testnet (a C-owner: true).
// POST /api/passkey/vault {owner} — deploys + inits a Rentstar vault owned by `owner` (relayer pays;
// one per owner, rate-limited per client). Returns {vault, created, hashes}.
import { connection, type NextRequest } from "next/server";
import { body } from "@/server/demo";
import { rateLimit } from "@/server/rateLimit";
import { errorResponse, json } from "@/server/json";
import { keypair } from "@rentstar/scripts/lib/env";
import { accountExists, registry, vaultFor } from "@/server/sponsor";
import { BadRequest, deployments, tokenBalance } from "@/server/vault";

export async function GET(request: NextRequest) {
  await connection();
  const owner = request.nextUrl.searchParams.get("owner") ?? "";
  const e = registry()[owner];
  const [usdc, exists] = owner
    ? await Promise.all([tokenBalance(deployments().usdc, owner).catch(() => null), accountExists(owner)])
    : [null, false];
  return json({ vault: e?.vault ?? null, funded: e?.funded ?? null, relayer: keypair("relayer").publicKey(), keeper: keypair("keeper").publicKey(), usdc, exists });
}

export async function POST(request: Request) {
  await connection();
  try {
    const b = await body(request);
    if (typeof b.owner === "string" && !registry()[b.owner]) rateLimit(request, "vault");
    if (typeof b.owner !== "string") throw new BadRequest("body must be {owner}");
    return json(await vaultFor(b.owner));
  } catch (e) {
    return errorResponse(e);
  }
}
