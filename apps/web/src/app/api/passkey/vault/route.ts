// GET  /api/passkey/vault?owner=C…  — {vault|null, funded|null, relayer}: the vault created for this
// passkey smart account and the relayer public key (simulation source for sponsored calls).
// POST /api/passkey/vault {owner}   — deploys + inits a Rentstar vault owned by the smart account
// (relayer pays; one per owner). Returns {vault, created, hashes}.
import { connection, type NextRequest } from "next/server";
import { body } from "@/server/demo";
import { errorResponse, json } from "@/server/json";
import { keypair } from "@rentstar/scripts/lib/env";
import { registry, vaultFor } from "@/server/sponsor";
import { BadRequest } from "@/server/vault";

export async function GET(request: NextRequest) {
  await connection();
  const owner = request.nextUrl.searchParams.get("owner") ?? "";
  const e = registry()[owner];
  return json({ vault: e?.vault ?? null, funded: e?.funded ?? null, relayer: keypair("relayer").publicKey() });
}

export async function POST(request: Request) {
  await connection();
  try {
    const b = await body(request);
    if (typeof b.owner !== "string") throw new BadRequest("body must be {owner}");
    return json(await vaultFor(b.owner));
  } catch (e) {
    return errorResponse(e);
  }
}
