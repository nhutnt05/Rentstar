// Smoke test of every contract function on the DEPLOYED instances (Day 10 / P2).
//   pnpm smoke
// Leaves the demo seed as it was: on the main vault, pool, oracle and adapter it runs every view,
// writes that restore what they change (withdraw+deposit, trip+reset breaker, deploy+recall,
// pause+unpause, set_* to the current value), and expected errors as simulations. Writes that
// would leave a trace in the demo (add/cancel obligation, a real pay) run on a throwaway "smoke"
// vault deployed from the same Wasm and wired to the deployed adapter and pool; it pays 100 CLP
// (~0.1 USDC) to the landlord and gives the rest back to the tenant.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { contract, rpc } from "@stellar/stellar-sdk";
import { address, type Role } from "./lib/env";
import { client, fmtUsdc, other, send, USDC_UNIT, view } from "./lib/chain";
import { readDeployments, ROOT } from "./lib/deployments";
import { deployWasm } from "./deploy";

const DAY = 86_400n;

interface Config {
  owner: string;
  agent?: string | null;
  usdc: string;
  price_adapter: string;
  horizon_secs: bigint;
  haircut_bps: number;
  buffer: bigint;
  min_horizon_secs: bigint;
  min_haircut_bps: number;
  max_deploy_bps: number;
  pay_lead_secs: bigint;
  yield_enabled: boolean;
  demo_mode: boolean;
}

let n = 0;
let failed = 0;
const covered = new Set<string>();
const stepLog: { name: string; ok: boolean }[] = [];

async function step(name: string, fns: string[], fn: () => Promise<string | void>): Promise<void> {
  n++;
  try {
    const info = await fn();
    fns.forEach((f) => covered.add(f));
    stepLog.push({ name, ok: true });
    console.log(`PASS ${String(n).padStart(2)} ${name}${info ? `  | ${info}` : ""}`);
  } catch (e) {
    failed++;
    stepLog.push({ name, ok: false });
    console.log(`FAIL ${String(n).padStart(2)} ${name}\n     ${String((e as Error)?.message ?? e).split("\n")[0]}`);
  }
}

function check(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

/**
 * Simulates a call that must fail with contract error `code` (nothing is sent). Reads the RPC
 * simulation itself: the SDK's `result` turns a contract error into an `Err` value, not a throw.
 */
async function expectError(contractId: string, fn: string, args: Record<string, unknown>, code: number): Promise<string> {
  const tx = await contract.Client.invoke(await client(contractId, null), fn, args);
  const sim = tx.simulation;
  if (!sim || !rpc.Api.isSimulationError(sim)) throw new Error(`expected Error(Contract, #${code}), but the simulation succeeded`);
  if (!sim.error.includes(`Error(Contract, #${code})`)) throw new Error(`expected Error(Contract, #${code}), got: ${sim.error.split("\n")[0]}`);
  return `reverts #${code} as expected`;
}

/** Sends even when the SDK classes the call as read-only (rebalance's no-op path only extends TTL). */
async function sendForced(contractId: string, fn: string, args: Record<string, unknown>, role: Role): Promise<string> {
  const tx = await contract.Client.invoke(await client(contractId, role), fn, args);
  const sent = await tx.signAndSend({ force: true });
  return sent.sendTransactionResponse?.hash ?? "";
}

const tx = (hash: string) => `tx ${hash.slice(0, 10)}…`;

async function main(): Promise<void> {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json — run pnpm demo:reset");
  const { vault, mockYield: pool, mockOracle: oracle, priceAdapter: adapter } = d.contracts;
  const usdc = d.usdc;
  const tenant = address("tenant");
  const agent = address("agent");
  const keeper = address("keeper");
  const landlord = address("landlord");
  const CLP = other("CLP");
  const t0 = Date.now();
  console.log(`smoke on testnet: vault ${vault}`);

  // ---------- MockSep40Oracle ----------
  await step("oracle views", ["oracle.base", "oracle.decimals", "oracle.resolution", "oracle.assets", "oracle.last_timestamp", "oracle.lastprice", "oracle.prices", "oracle.price"], async () => {
    const dec = await view<number>(oracle, "decimals");
    check(dec === 14, `decimals ${dec}`);
    await view(oracle, "base");
    check((await view<number>(oracle, "resolution")) === 300, "resolution");
    const assets = await view<unknown[]>(oracle, "assets");
    const ts = await view<bigint>(oracle, "last_timestamp");
    const last = await view<{ price: bigint; timestamp: bigint } | undefined>(oracle, "lastprice", { asset: CLP });
    check(!!last && last.price > 0n, "no CLP price");
    const recs = await view<unknown[]>(oracle, "prices", { asset: CLP, records: 5 });
    await view(oracle, "price", { asset: CLP, timestamp: last!.timestamp });
    return `${assets.length} assets, CLP ${last!.price} @ ${ts}, ${recs.length} records`;
  });
  await step("oracle init twice", ["oracle.init"], () =>
    expectError(oracle, "init", { admin: tenant, base: other("USD"), decimals: 14, resolution: 300 }, 1),
  );
  await step("oracle set_price (relayer, current price, now)", ["oracle.set_price"], async () => {
    const last = (await view<{ price: bigint }>(oracle, "lastprice", { asset: CLP })).price;
    const now = BigInt(Math.floor(Date.now() / 1000));
    const r = await send(oracle, "set_price", { asset: CLP, price: last, timestamp: now }, "relayer");
    return tx(r.hash);
  });
  await step("oracle shock 0 bps (no price change)", ["oracle.shock"], async () => {
    const before = (await view<{ price: bigint }>(oracle, "lastprice", { asset: CLP })).price;
    const r = await send(oracle, "shock", { asset: CLP, bps: 0 }, "relayer");
    const after = (await view<{ price: bigint }>(oracle, "lastprice", { asset: CLP })).price;
    check(before === after, `price moved ${before} -> ${after}`);
    return tx(r.hash);
  });

  // ---------- PriceAdapter ----------
  await step("adapter price / price_unchecked (CLP mock, ARS Reflector testnet)", ["adapter.price", "adapter.price_unchecked"], async () => {
    const clp = await view<{ price: bigint }>(adapter, "price", { currency: "CLP" });
    const raw = await view<{ price: bigint }>(adapter, "price_unchecked", { currency: "CLP" });
    check(clp.price === raw.price, "checked != unchecked");
    const ars = await view<{ price: bigint; timestamp: bigint }>(adapter, "price_unchecked", { currency: "ARS" });
    return `CLP ${clp.price}, ARS ${ars.price} @ ${ars.timestamp}`;
  });
  await step("adapter init twice", ["adapter.init"], () => expectError(adapter, "init", { admin: tenant, source: oracle, max_age_secs: 1n }, 1));
  await step("adapter set_source / set_max_age / set_currency_source (same values, admin)", ["adapter.set_source", "adapter.set_max_age", "adapter.set_currency_source"], async () => {
    await send(adapter, "set_source", { source: oracle }, "admin");
    await send(adapter, "set_max_age", { secs: 5n * DAY }, "admin");
    const r = await send(adapter, "set_currency_source", { currency: "ARS", source: d.reflectorTestnet }, "admin");
    return tx(r.hash);
  });

  // ---------- MockYieldPool ----------
  await step("pool views", ["pool.now", "pool.total_owed", "pool.balance", "pool.apy_bps", "pool.is_paused"], async () => {
    await view(pool, "now");
    const owed = await view<bigint>(pool, "total_owed");
    const bal = await view<bigint>(pool, "balance", { of: vault });
    const apy = await view<number>(pool, "apy_bps");
    check(!(await view<boolean>(pool, "is_paused")), "pool paused");
    return `apy ${apy} bps, owed ${fmtUsdc(owed)}, vault position ${fmtUsdc(bal)}`;
  });
  await step("pool init twice", ["pool.init"], () => expectError(pool, "init", { admin: tenant, usdc, apy_bps: 1 }, 1));
  await step("pool set_apy (same) / pause + unpause / set_time_offset (same)", ["pool.set_apy", "pool.pause", "pool.unpause", "pool.set_time_offset"], async () => {
    const apy = await view<number>(pool, "apy_bps");
    await send(pool, "set_apy", { apy_bps: apy }, "relayer");
    await send(pool, "pause", {}, "relayer");
    check(await view<boolean>(pool, "is_paused"), "not paused");
    await send(pool, "unpause", {}, "relayer");
    check(!(await view<boolean>(pool, "is_paused")), "still paused");
    // The pool's offset is kept equal to the main vault's demo clock (02 §6; scripts/demo.ts).
    const r = await send(pool, "set_time_offset", { secs: await view<bigint>(vault, "time_offset") }, "relayer");
    return tx(r.hash);
  });
  await step("pool sweep (simulated only: keeps the interest seed)", ["pool.sweep"], async () => {
    const free = await view<bigint>(pool, "sweep");
    return `would sweep ${fmtUsdc(free)}`;
  });

  // ---------- Vault: views ----------
  const cfg = await view<Config>(vault, "config");
  await step("vault views", ["vault.now", "vault.config", "vault.breaker", "vault.required_reserve", "vault.liquid", "vault.deployed", "vault.total_assets", "vault.ladder", "vault.obligation", "vault.obligations", "vault.adapters", "vault.demo_operator", "vault.time_offset"], async () => {
    await view(vault, "now");
    check(cfg.owner === tenant, "owner is not the tenant");
    check(!(await view<boolean>(vault, "breaker")), "breaker on");
    const req = await view<bigint>(vault, "required_reserve");
    const liq = await view<bigint>(vault, "liquid");
    const dep = await view<bigint>(vault, "deployed");
    const total = await view<bigint>(vault, "total_assets");
    check(total === liq + dep, "total != liquid + deployed");
    check(liq >= req, "ladder broken");
    const rows = await view<unknown[]>(vault, "ladder", { days: 35 });
    const o = await view<{ id: number } | undefined>(vault, "obligation", { id: d.seed?.obligationId ?? 0 });
    check(!!o, "seed obligation missing");
    const all = await view<unknown[]>(vault, "obligations");
    check((await view<string[]>(vault, "adapters")).includes(pool), "pool not allow-listed");
    check((await view<string | undefined>(vault, "demo_operator")) === keeper, "demo operator is not the keeper");
    await view(vault, "time_offset");
    return `liquid ${fmtUsdc(liq)} ≥ required ${fmtUsdc(req)}, ${all.length} obligation(s), ${rows.length} ladder rows`;
  });

  // ---------- Vault: expected errors (simulated) ----------
  await step("vault init twice", ["vault.init"], () => expectError(vault, "init", { cfg }, 1));
  await step("vault pay before due", ["vault.pay (NotDue)"], () => expectError(vault, "pay", { id: d.seed?.obligationId ?? 0 }, 12));
  await step("vault withdraw beyond the ladder", ["vault.withdraw (LadderBreach)"], async () => {
    const liq = await view<bigint>(vault, "liquid");
    return expectError(vault, "withdraw", { amount: liq }, 3);
  });
  await step("vault trip_breaker by a stranger", ["vault.trip_breaker (NotAuthorized)"], () => expectError(vault, "trip_breaker", { caller: landlord }, 2));

  // ---------- Vault: restoring writes ----------
  await step("vault withdraw 1 + deposit 1 USDC (tenant)", ["vault.withdraw", "vault.deposit"], async () => {
    await send(vault, "withdraw", { amount: USDC_UNIT }, "tenant");
    const r = await send(vault, "deposit", { amount: USDC_UNIT }, "tenant");
    return tx(r.hash);
  });
  await step("vault set_policy / set_agent / set_demo_operator (same values)", ["vault.set_policy", "vault.set_agent", "vault.set_demo_operator"], async () => {
    await send(vault, "set_policy", { horizon_secs: cfg.horizon_secs, haircut_bps: cfg.haircut_bps, buffer: cfg.buffer, max_deploy_bps: cfg.max_deploy_bps }, "tenant");
    await send(vault, "set_agent", { agent }, "tenant");
    const r = await send(vault, "set_demo_operator", { operator: keeper }, "tenant");
    return tx(r.hash);
  });
  await step("vault set_time_offset (keeper, same value)", ["vault.set_time_offset"], async () => {
    const off = await view<bigint>(vault, "time_offset");
    const r = await send(vault, "set_time_offset", { caller: keeper, secs: off }, "keeper");
    return tx(r.hash);
  });
  await step("vault trip_breaker (agent) + reset_breaker (owner)", ["vault.trip_breaker", "vault.reset_breaker"], async () => {
    await send(vault, "trip_breaker", { caller: agent }, "agent");
    let blocked = "";
    let r: { hash: string };
    try {
      check(await view<boolean>(vault, "breaker"), "breaker not on");
      blocked = await expectError(vault, "deploy_excess", { caller: tenant, adapter: pool, amount: USDC_UNIT }, 8);
    } finally {
      r = await send(vault, "reset_breaker", {}, "tenant"); // always restore the demo
    }
    check(!(await view<boolean>(vault, "breaker")), "breaker still on");
    return `deploy ${blocked} while on; ${tx(r.hash)}`;
  });
  await step("vault add_adapter (duplicate = no-op)", ["vault.add_adapter"], async () => {
    const r = await send(vault, "add_adapter", { adapter: pool }, "tenant");
    check((await view<string[]>(vault, "adapters")).length === 1, "adapter list changed");
    return tx(r.hash);
  });
  await step("vault deploy_excess 1 USDC (owner) + recall 1 USDC (agent)", ["vault.deploy_excess", "vault.recall"], async () => {
    const before = await view<bigint>(vault, "liquid");
    await send(vault, "deploy_excess", { caller: tenant, adapter: pool, amount: USDC_UNIT }, "tenant");
    await expectError(vault, "remove_adapter", { adapter: pool }, 20);
    const r = await send(vault, "recall", { caller: agent, adapter: pool, amount: USDC_UNIT }, "agent");
    check((await view<bigint>(vault, "liquid")) === before, "liquid changed");
    return `remove_adapter blocked while funded (#20); ${tx(r.hash)}`;
  });
  covered.add("vault.remove_adapter (AdapterNotEmpty)");
  await step("vault agent_execute (current horizon/haircut, no moves)", ["vault.agent_execute"], async () => {
    const r = await send(
      vault,
      "agent_execute",
      { p: { horizon_secs: cfg.horizon_secs, haircut_bps: cfg.haircut_bps, deploy_adapter: undefined, deploy_amount: 0n, recall_adapter: undefined, recall_amount: 0n } },
      "agent",
    );
    return tx(r.hash);
  });
  await step("vault rebalance (keeper; extends TTL)", ["vault.rebalance"], async () => {
    return tx(await sendForced(vault, "rebalance", {}, "keeper"));
  });

  // ---------- Throwaway smoke vault: add / pay / cancel / remove_adapter ----------
  const smoke = deployWasm("rentstar_vault");
  await step("smoke vault init (same Wasm, deployed adapter)", ["smoke.init"], async () => {
    const r = await send(smoke, "init", { cfg: { ...cfg, demo_mode: true } }, "admin");
    await send(smoke, "add_adapter", { adapter: pool }, "tenant");
    return `${smoke}; ${tx(r.hash)}`;
  });
  await step("smoke vault add_obligation 100 CLP due now + pay (keeper)", ["vault.add_obligation", "vault.pay"], async () => {
    const fund = 2_000_000n; // 0.2 USDC
    await send(vault, "withdraw", { amount: fund }, "tenant"); // owner moves 0.2 USDC from the demo vault to the smoke vault
    await send(smoke, "deposit", { amount: fund }, "tenant");
    const now = await view<bigint>(smoke, "now");
    const { result: id } = await send<number>(
      smoke,
      "add_obligation",
      { payee: landlord, currency: "CLP", amount_local: 100n, local_decimals: 0, first_due: now + 60n, interval_secs: 0n, count: 1, indexation_bps: 0, memo: "smoke test" },
      "tenant",
    );
    const before = await view<bigint>(usdc, "balance", { id: landlord });
    const r = await send(smoke, "pay", { id }, "keeper");
    const paid = (await view<bigint>(usdc, "balance", { id: landlord })) - before;
    check(paid > 0n, "landlord got nothing");
    await expectError(smoke, "pay", { id }, 13);
    return `landlord +${fmtUsdc(paid)} USDC, second pay #13; ${tx(r.hash)}`;
  });
  covered.add("vault.pay (AlreadyCompleted)");
  await step("smoke vault add_obligation + cancel_obligation (owner + payee)", ["vault.cancel_obligation"], async () => {
    const now = await view<bigint>(smoke, "now");
    const { result: id } = await send<number>(
      smoke,
      "add_obligation",
      { payee: landlord, currency: "CLP", amount_local: 100n, local_decimals: 0, first_due: now + DAY, interval_secs: 0n, count: 1, indexation_bps: 0, memo: "smoke cancel" },
      "tenant",
    );
    const r = await send(smoke, "cancel_obligation", { id }, "tenant", ["landlord"]);
    return tx(r.hash);
  });
  await step("smoke vault remove_adapter (empty) + withdraw the rest to the owner", ["vault.remove_adapter"], async () => {
    await send(smoke, "remove_adapter", { adapter: pool }, "tenant");
    const left = await view<bigint>(smoke, "liquid");
    if (left > 0n) await send(smoke, "withdraw", { amount: left }, "tenant");
    if (left > 0n) await send(vault, "deposit", { amount: left }, "tenant"); // back into the demo vault
    return `returned ${fmtUsdc(left)} USDC to the demo vault`;
  });

  // ---------- Final: the demo seed is intact ----------
  await step("demo vault still consistent", [], async () => {
    const liq = await view<bigint>(vault, "liquid");
    const req = await view<bigint>(vault, "required_reserve");
    check(liq >= req, "ladder broken");
    check(!(await view<boolean>(vault, "breaker")), "breaker on");
    return `liquid ${fmtUsdc(liq)} (−${fmtUsdc(2_000_000n)} + returned change), required ${fmtUsdc(req)}`;
  });

  const secs = Math.round((Date.now() - t0) / 1000);
  console.log(`\n${n - failed}/${n} steps passed, ${covered.size} function checks, ${secs} s`);
  // Summary of the last run in logs/smoke.json (no secrets: step names and counts only).
  mkdirSync(resolve(ROOT, "logs"), { recursive: true });
  writeFileSync(
    resolve(ROOT, "logs/smoke.json"),
    JSON.stringify({ ts: new Date().toISOString(), vault, passed: n - failed, total: n, functions: covered.size, secs, steps: stepLog }, null, 2) + "\n",
  );
  if (failed > 0) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
