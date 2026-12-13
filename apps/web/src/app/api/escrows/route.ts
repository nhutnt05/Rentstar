// GET /api/escrows?vault= — Trustless Work escrows that are payees of the vault's obligations, read
// from the escrow contracts themselves (`get_escrow`, not the TW indexer), plus their USDC balance.
// Returns {escrows: {[contractId]: EscrowJson}}; payees that are not TW escrows are left out.
import { connection, type NextRequest } from "next/server";
import { StrKey } from "@stellar/stellar-sdk";
import type { EscrowJson } from "@/lib/escrow";
import { errorResponse, json } from "@/server/json";
import { escrowState } from "@/server/tw";
import { readVault, resolveVault } from "@/server/vault";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const vault = resolveVault(request.nextUrl.searchParams.get("vault"));
    const s = await readVault(vault);
    const ids = [...new Set(s.obligations.map((o) => o.payee).filter((p) => StrKey.isValidContract(p) && p !== vault))];
    const found = await Promise.all(ids.map((id) => escrowState(id)));
    const escrows: Record<string, EscrowJson> = {};
    for (const e of found) if (e) escrows[e.contractId] = e;
    return json({ escrows });
  } catch (e) {
    return errorResponse(e);
  }
}
