// GET /api/state?vault= — on-chain views + engine ladder, runway, investable (docs/03 §5).
import { connection, type NextRequest } from "next/server";
import { investable, ladder, requiredReserve, runway } from "@rentstar/engine";
import { errorResponse, json } from "@/server/json";
import { isSandboxVault } from "@/server/sponsor";
import { deployments, readVault, resolveVault } from "@/server/vault";

const LADDER_DAYS = 400; // next 6–12 occurrences of a monthly rent

export async function GET(request: NextRequest) {
  await connection(); // request-time only: never prerender (reads the chain)
  try {
    const vault = resolveVault(request.nextUrl.searchParams.get("vault"));
    const d = deployments();
    const s = await readVault(vault);
    const st = s.state;
    const ownerUsdc = s.ownerUsdc;
    return json({
      network: "testnet",
      vault,
      contracts: { ...d.contracts, usdc: d.usdc },
      vaults: { main: d.contracts.vault, tr: d.trVault?.vault ?? null },
      /** main / tr = seeded demo vaults; sandbox = created here for a visitor (docs/10 §7). */
      kind: vault === d.contracts.vault ? "main" : vault === d.trVault?.vault ? "tr" : isSandboxVault(vault) ? "sandbox" : "other",
      demoOperator: s.demoOperator,
      /** Seeded demo landlord (G…, has a USDC trustline): default payee for a sandbox rent. */
      demoLandlord: d.identities.landlord ?? null,
      demoMode: s.config.demo_mode,
      now: st.now,
      owner: s.config.owner,
      /** Owner's wallet USDC (deposit max); null if unreadable. */
      ownerUsdc,
      agent: s.config.agent ?? null,
      breaker: s.breaker,
      adapters: s.adapters,
      policy: {
        horizonSecs: s.config.horizon_secs, haircutBps: s.config.haircut_bps, buffer: s.config.buffer,
        maxDeployBps: s.config.max_deploy_bps, minHorizonSecs: s.config.min_horizon_secs,
        minHaircutBps: s.config.min_haircut_bps, payLeadSecs: s.config.pay_lead_secs, yieldEnabled: s.config.yield_enabled,
      },
      liquid: st.liquid,
      deployed: st.deployed,
      totalAssets: st.liquid + st.deployed,
      required: s.requiredOnChain,
      requiredError: s.requiredError,
      requiredEngine: requiredReserve(st),
      stalePrices: s.stalePrices,
      prices: st.prices,
      obligations: s.obligations.map((o) => ({ ...o, status: o.status.tag })),
      ladder: ladder(st, LADDER_DAYS),
      runway: runway(st),
      investable: investable(st),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
