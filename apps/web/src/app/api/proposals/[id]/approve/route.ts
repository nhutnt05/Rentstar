// POST /api/proposals/:id/approve?vault=  body {message, signature}
// The vault owner signs an approval message (SEP-53) in the wallet; the server checks it, takes the
// proposal it showed (store, else a rebuild with the same id), re-checks the engine prediction on the
// live vault, and submits agent_execute with the AGENT key (docs/03 §4 step 5, §5).
// A proposal the vault rejects is still put on chain as a failed tx (scripts/agent.ts) for the explorer.
import { connection, type NextRequest } from "next/server";
import { agentExecute, logAgent } from "@rentstar/scripts/agent";
import { checkApproval } from "@/lib/agent/approval";
import { predictRevert } from "@/lib/agent/proposals";
import { agentInputs, rememberProposals, storedProposal, toContractParams } from "@/server/agent";
import { json, errorResponse } from "@/server/json";
import { BadRequest, resolveVault } from "@/server/vault";

const ERROR_NAMES: Record<number, string> = {
  2: "NotAuthorized", 3: "LadderBreach", 4: "PriceUnavailable", 5: "StalePrice", 6: "AdapterNotAllowed", 7: "AdapterPaused",
  8: "BreakerOn", 9: "YieldDisabled", 10: "ExposureLimit", 11: "BelowFloor", 14: "InsufficientLiquidity", 18: "MathOverflow", 22: "InvalidAmount",
};

// One submission at a time (the agent account's sequence number) and each signature used once.
let queue: Promise<unknown> = Promise.resolve();
const used = new Set<string>();

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    const { id } = await params;
    const vault = resolveVault(request.nextUrl.searchParams.get("vault"));
    const body = (await request.json().catch(() => null)) as { message?: unknown; signature?: unknown } | null;
    if (!body || typeof body.message !== "string" || typeof body.signature !== "string") {
      throw new BadRequest("body must be {message, signature}");
    }
    const { message, signature } = body;

    const run = queue.then(async () => {
      const { snap, ctx, proposals } = await agentInputs(vault);
      const owner = snap.config.owner;
      const refused = checkApproval(message, signature, { vault, proposal: id, owner }, Date.now());
      if (refused) return json({ error: refused }, { status: 403 });
      if (used.has(signature)) return json({ error: "this approval was already used: sign again" }, { status: 409 });
      rememberProposals(vault, proposals);
      const proposal = storedProposal(vault, id);
      const stale = { error: "the vault changed since this proposal was made: refresh and review again" };
      if (!proposal) return json(stale, { status: 409 });
      if (proposal.noop) return json({ error: "nothing to execute" }, { status: 400 });
      // Execute what the owner saw only if the engine still predicts the same outcome on the live vault.
      const now = predictRevert(ctx, proposal.params);
      if (now !== proposal.revertReason) return json({ ...stale, engineNow: now, engineThen: proposal.revertReason }, { status: 409 });
      used.add(signature);

      const p = toContractParams(proposal.params);
      const result = await agentExecute(vault, p);
      const name = result.status === "reverted" && result.code !== null ? ERROR_NAMES[result.code] ?? `#${result.code}` : null;
      logAgent({
        vault, proposal: id, kind: proposal.kind, params: p, approvedBy: owner,
        expectedRevert: proposal.revertReason, ...result, ...(name ? { errorName: name } : {}),
      });
      return json({ id, kind: proposal.kind, expectedRevert: proposal.revertReason, ...result, errorName: name });
    });
    queue = run.catch(() => undefined);
    return await run;
  } catch (e) {
    return errorResponse(e);
  }
}
