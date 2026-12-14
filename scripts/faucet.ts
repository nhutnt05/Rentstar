// Refill the self-serve sandbox faucet (docs/10 §7, docs/06): moves USDC to the relayer float from
//   1. the demo landlord: it receives every sandbox rent, so visitors' payments flow back here;
//   2. admin, only what is above ADMIN_KEEP (what the next demo:reset needs; default 0 = recycle
//      brings it back anyway, the relayer is one of the identities it sweeps).
// Never touches a vault or the pool, so the live demo keeps running. CLI only: the web server
// never holds the landlord or admin key (next.config.ts).
//   pnpm faucet:refill            target = RELAYER_FLOAT_USDC (default 25)
//   pnpm faucet:refill 40         target = 40 USDC
import { pathToFileURL } from "node:url";
import { address, type Role } from "./lib/env";
import { fmtUsdc, send, USDC_UNIT, view } from "./lib/chain";
import { readDeployments } from "./lib/deployments";

/** How much each source gives to bring the relayer from `have` to `target` (pure, tested). */
export function refillPlan(target: bigint, have: bigint, sources: { role: Role; spare: bigint }[]): { role: Role; amount: bigint }[] {
  let need = target > have ? target - have : 0n;
  const out: { role: Role; amount: bigint }[] = [];
  for (const s of sources) {
    if (need === 0n) break;
    const amount = s.spare < need ? s.spare : need;
    if (amount > 0n) {
      out.push({ role: s.role, amount });
      need -= amount;
    }
  }
  return out;
}

const whole = (v: string | undefined, fallback: number): bigint => {
  const n = Math.floor(Number(v ?? fallback));
  return BigInt(Number.isFinite(n) && n >= 0 ? n : fallback) * USDC_UNIT;
};

async function main(): Promise<void> {
  const d = readDeployments();
  const usdc = d?.usdc ?? process.env.USDC_TESTNET?.trim();
  if (!usdc) throw new Error("missing USDC_TESTNET");
  const target = whole(process.argv[2] ?? process.env.RELAYER_FLOAT_USDC, 25);
  const adminKeep = whole(process.env.ADMIN_KEEP_USDC, 0);
  const relayer = address("relayer");
  const bal = (r: Role) => view<bigint>(usdc, "balance", { id: address(r) });
  const [have, landlord, admin] = await Promise.all([bal("relayer"), bal("landlord"), bal("admin")]);
  console.log(`relayer ${fmtUsdc(have)} USDC, target ${fmtUsdc(target)}; landlord ${fmtUsdc(landlord)}, admin ${fmtUsdc(admin)} (keeps ${fmtUsdc(adminKeep)})`);
  const plan = refillPlan(target, have, [
    { role: "landlord", spare: landlord },
    { role: "admin", spare: admin > adminKeep ? admin - adminKeep : 0n },
  ]);
  if (plan.length === 0) {
    console.log(have >= target ? "faucet already full" : "no spare USDC: claim https://faucet.circle.com (Stellar testnet) for the landlord or admin address");
    return;
  }
  for (const p of plan) {
    const { hash } = await send(usdc, "transfer", { from: address(p.role), to: relayer, amount: p.amount }, p.role);
    console.log(`ok   ${p.role} -> relayer ${fmtUsdc(p.amount)} USDC (${hash})`);
  }
  const after = await bal("relayer");
  console.log(`relayer now ${fmtUsdc(after)} USDC = ${after / 50_000_000n} sandbox top-ups of 5 USDC`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
