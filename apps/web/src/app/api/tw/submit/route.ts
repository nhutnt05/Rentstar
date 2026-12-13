// POST /api/tw/submit?vault=  {signedXdr} — submits a wallet-signed Trustless Work tx through TW
// `/helper/send-transaction` (docs/03 §6). Only txs whose source is the vault owner are relayed.
// Returns {hash, contractId?} (contractId after a deploy).
import { connection, type NextRequest } from "next/server";
import { FeeBumpTransaction, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { submitSigned } from "@rentstar/scripts/tw";
import { errorResponse, json } from "@/server/json";
import { TwError } from "@/server/tw";
import { BadRequest, readVault, resolveVault } from "@/server/vault";

export async function POST(request: NextRequest) {
  await connection();
  try {
    const vault = resolveVault(request.nextUrl.searchParams.get("vault"));
    const b = (await request.json().catch(() => null)) as { signedXdr?: unknown } | null;
    if (!b || typeof b.signedXdr !== "string") throw new BadRequest("body must be {signedXdr}");
    let tx;
    try {
      tx = TransactionBuilder.fromXDR(b.signedXdr, Networks.TESTNET);
    } catch {
      throw new BadRequest("signedXdr is not a testnet transaction");
    }
    if (tx instanceof FeeBumpTransaction) throw new BadRequest("fee-bump transactions are not relayed");
    const owner = (await readVault(vault)).config.owner;
    if (tx.source !== owner) return json({ error: "only transactions from the vault owner are relayed" }, { status: 403 });
    if (tx.signatures.length === 0) throw new BadRequest("transaction is not signed");
    const r = await submitSigned(b.signedXdr);
    return json({ hash: Buffer.from(tx.hash()).toString("hex"), status: r.status ?? null, contractId: r.contractId ?? null });
  } catch (e) {
    if (e instanceof TwError) return json({ error: e.message }, { status: e.status >= 500 ? 502 : 400 });
    return errorResponse(e);
  }
}
