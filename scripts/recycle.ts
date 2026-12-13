// USDC recycling (docs/06): pull every USDC of the previous deployment back to admin
// so demo:reset never needs the faucet. Each step logs and continues on error.
import { pathToFileURL } from "node:url";
import { address, ROLES, type Role } from "./lib/env";
import { fmtUsdc, send, view } from "./lib/chain";
import { readDeployments } from "./lib/deployments";

interface ObligationView {
  id: number;
  payee: string;
  status: { tag: string } | string;
}

const statusTag = (s: ObligationView["status"]): string => (typeof s === "string" ? s : s.tag);

/** Pool admin call: relayer since Day 7; pools deployed earlier have the admin key as admin. */
async function poolAdmin(pool: string, fn: "unpause" | "sweep"): Promise<unknown> {
  try {
    return await send(pool, fn, {}, "relayer");
  } catch {
    return send(pool, fn, {}, "admin");
  }
}

async function step(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    console.log(`ok   ${label}`);
  } catch (e) {
    console.log(`skip ${label}: ${(e as Error).message.split("\n")[0]}`);
  }
}

/** Recall from every adapter, cancel our obligations, withdraw all liquid to the owner (tenant). */
async function drainVault(vault: string, tenant: string): Promise<void>{
  console.log(`vault ${vault}`);
  const adapters = await view<string[]>(vault, "adapters").catch(() => [] as string[]);
  for (const a of adapters) {
    await step(`recall from ${a}`, async () => {
      const bal = await view<bigint>(a, "balance", { of: vault });
      if (bal > 0n) await send(vault, "recall", { caller: tenant, adapter: a, amount: bal }, "tenant");
    });
  }
  const ours = new Map<string, Role>(ROLES.map((r) => [address(r), r]));
  const obligations = await view<ObligationView[]>(vault, "obligations").catch(() => [] as ObligationView[]);
  for (const o of obligations) {
    const payee = ours.get(o.payee);
    if (statusTag(o.status) !== "Active" || !payee) continue;
    const cosigners = payee === "tenant" ? [] : [payee];
    await step(`cancel obligation #${o.id}`, () => send(vault, "cancel_obligation", { id: o.id }, "tenant", cosigners));
  }
  // An obligation paid to a Trustless Work escrow cannot be cancelled (the payee must co-sign and the
  // escrow contract cannot), so its reserve stays: withdraw liquid − required_reserve then.
  await step("vault withdraw all", async () => {
    const liquid = await view<bigint>(vault, "liquid");
    const required = await view<bigint>(vault, "required_reserve").catch(() => 0n);
    const amount = liquid - required;
    if (amount > 0n) await send(vault, "withdraw", { amount }, "tenant");
    if (required > 0n) console.log(`  kept ${fmtUsdc(required)} USDC reserved for obligations we cannot cancel`);
  });
}

/** Returns admin USDC after recycling. */
export async function recycleAll(): Promise<bigint> {
  const t0 = Date.now();
  const d = readDeployments();
  const usdc = d?.usdc ?? process.env.USDC_TESTNET?.trim();
  if (!usdc) throw new Error("missing USDC_TESTNET");

  if (!d) {
    console.log("no deployments/testnet.json — nothing to recall; consolidating balances only");
  } else {
    const { vault, mockYield } = d.contracts;
    const tenant = address("tenant");

    // 1. Unpause the old pool so the vault can recall.
    await step("pool unpause", async () => {
      if (await view<boolean>(mockYield, "is_paused")) await poolAdmin(mockYield, "unpause");
    });

    // 2. Old vaults (main + Türkiye mode): recall all, cancel our obligations, withdraw everything.
    for (const v of [vault, d.trVault?.vault].filter((x): x is string => Boolean(x))) await drainVault(v, tenant);

    // 3. Old pool: sweep the unused interest seed to admin (mock-only, 02 §6).
    await step("pool sweep", () => poolAdmin(mockYield, "sweep"));
  }

  // 4. Every non-admin identity sends its whole USDC balance to admin (XLM stays for fees).
  const admin = address("admin");
  for (const r of ROLES.filter((x) => x !== "admin")) {
    await step(`${r} -> admin`, async () => {
      const bal = await view<bigint>(usdc, "balance", { id: address(r) });
      if (bal > 0n) await send(usdc, "transfer", { from: address(r), to: admin, amount: bal }, r);
    });
  }

  // 5. Report.
  const bal = await view<bigint>(usdc, "balance", { id: admin });
  console.log(`admin USDC: ${fmtUsdc(bal)} (seed needs 185) — recycle took ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return bal;
}

async function main(): Promise<void> {
  await recycleAll();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
