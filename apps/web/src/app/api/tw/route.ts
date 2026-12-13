// POST /api/tw?vault=  — build an unsigned Trustless Work tx for the vault owner's wallet (docs/03 §6).
//   {action:"deploy", owner, landlord, milestones:[{description, amount:"stroops"}]}
//   {action:"approve"|"release", owner, escrow, milestone}
// Returns {xdr}. The wallet signs it and POSTs it to /api/tw/submit. TW_API_KEY stays on the server.
// Only the vault owner may use it (keeps our TW rate limit for the owner's own escrows).
import { connection, type NextRequest } from "next/server";
import { StrKey } from "@stellar/stellar-sdk";
import { buildApprove, buildDeploy, buildRelease, readEscrow } from "@rentstar/scripts/tw";
import { errorResponse, json } from "@/server/json";
import { parseMilestones, platformAddress, TwError } from "@/server/tw";
import { BadRequest, readVault, resolveVault } from "@/server/vault";

export async function POST(request: NextRequest) {
  await connection();
  try {
    const vault = resolveVault(request.nextUrl.searchParams.get("vault"));
    const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b.action !== "string" || typeof b.owner !== "string") throw new BadRequest("body must have action and owner");
    const owner = (await readVault(vault)).config.owner;
    if (b.owner !== owner) return json({ error: "only the vault owner can create or release its escrows" }, { status: 403 });

    if (b.action === "deploy") {
      const landlord = b.landlord;
      if (typeof landlord !== "string" || !StrKey.isValidEd25519PublicKey(landlord)) throw new BadRequest("landlord must be a G… address");
      if (landlord === owner) throw new BadRequest("the landlord cannot be the vault owner");
      const milestones = parseMilestones(b.milestones);
      const platform = platformAddress();
      const xdr = await buildDeploy({
        engagementId: `rentstar-${vault.slice(0, 8)}-${Date.now()}`,
        title: "Rentstar rent escrow",
        description: `Rent paid by Rentstar vault ${vault}. Milestone 0 = security deposit, then one per payment.`,
        milestones,
        receiver: landlord,
        serviceProvider: landlord,
        approver: owner,
        releaseSigner: owner,
        platformAddress: platform,
        disputeResolver: platform,
        signer: owner,
      });
      return json({ xdr });
    }

    if (b.action === "approve" || b.action === "release") {
      const escrow = b.escrow;
      const i = b.milestone;
      if (typeof escrow !== "string" || !StrKey.isValidContract(escrow)) throw new BadRequest("escrow must be a C… address");
      if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || i > 36) throw new BadRequest("milestone must be an index");
      const e = await readEscrow(escrow).catch(() => null);
      if (!e) throw new BadRequest("not a Trustless Work escrow");
      const role = b.action === "approve" ? e.roles.approver : e.roles.release_signer;
      if (role !== owner) return json({ error: `the vault owner is not the ${b.action === "approve" ? "approver" : "release signer"} of this escrow` }, { status: 403 });
      const xdr = b.action === "approve" ? await buildApprove(escrow, i, owner) : await buildRelease(escrow, i, owner);
      return json({ xdr });
    }
    throw new BadRequest("action must be deploy, approve or release");
  } catch (e) {
    if (e instanceof TwError) return json({ error: e.message }, { status: e.status >= 500 ? 502 : 400 });
    return errorResponse(e);
  }
}
