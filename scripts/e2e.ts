// Headless E2E on testnet (Day 5 milestone). Recycles USDC, deploys a FRESH set of contracts
// (deployments/testnet.json is overwritten), then runs:
//   deposit -> add obligation -> deploy_excess -> shock CLP +12% -> keeper rebalance ->
//   agent greedy (deploy 90% of total, haircut = floor) expects LadderBreach ->
//   set_time_offset to due -> keeper pay -> Paid event + landlord balance == engine expected USDC.
// Leaves the vault shocked and time-shifted: run `pnpm demo:reset` afterwards for the demo seed.
import { scValToNative, rpc } from "@stellar/stellar-sdk";
import { investable, occurrenceUsdc, requiredReserve } from "@rentstar/engine";
import { address } from "./lib/env";
import { fmtUsdc, other, send, TESTNET_SERVER, USDC_UNIT, view } from "./lib/chain";
import { classifyError } from "./lib/keeper-logic";
import { readState } from "./lib/state";
import { recycleAll } from "./recycle";
import { deployAll } from "./deploy";
import { keeperOnce } from "./keeper";

const DAY = 86_400n;
const DEPOSIT = 180n * USDC_UNIT;
const POOL_SEED = 5n * USDC_UNIT;
const LADDER_BREACH = 3;

let n = 0;
async function step<T>(name: string, fn: () => Promise<{ tx?: string | null; info?: string; value?: T }>): Promise<T | undefined> {
  n++;
  const t0 = Date.now();
  try {
    const r = await fn();
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`PASS ${String(n).padStart(2)} ${name}${r.tx ? `  tx ${r.tx}` : ""}${r.info ? `  | ${r.info}` : ""}  (${secs}s)`);
    return r.value;
  } catch (e) {
    console.log(`FAIL ${String(n).padStart(2)} ${name}\n     cause: ${String((e as Error)?.message ?? e).split("\n").slice(0, 3).join(" | ")}`);
    process.exit(1);
  }
}

function check(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

async function main(): Promise<void> {
  const t0 = Date.now();
  await step("recycle USDC to admin", async () => {
    const bal = await recycleAll();
    check(bal >= DEPOSIT + POOL_SEED, `admin has ${fmtUsdc(bal)} USDC, needs ${fmtUsdc(DEPOSIT + POOL_SEED)}`);
    return { info: `admin ${fmtUsdc(bal)} USDC` };
  });
  const d = (await step("deploy fresh contracts (+ relayer --once)", async () => {
    const d = await deployAll();
    return { value: d, info: `vault ${d.contracts.vault}` };
  }))!;
  const { vault, mockYield, mockOracle } = d.contracts;
  const usdc = d.usdc;
  const tenant = address("tenant");
  const landlord = address("landlord");

  await step("deposit 180 USDC (tenant)", async () => {
    await send(usdc, "transfer", { from: address("admin"), to: tenant, amount: DEPOSIT }, "admin");
    await send(usdc, "transfer", { from: address("admin"), to: mockYield, amount: POOL_SEED }, "admin"); // pool interest seed
    const { hash } = await send(vault, "deposit", { amount: DEPOSIT }, "tenant");
    check((await view<bigint>(vault, "liquid")) === DEPOSIT, "liquid != 180");
    return { tx: hash };
  });

  await step("add obligation 45,000 CLP x 6 monthly, first due +10d", async () => {
    const now = await view<bigint>(vault, "now");
    const { hash, result } = await send<number>(
      vault,
      "add_obligation",
      {
        payee: landlord, currency: "CLP", amount_local: 45_000n, local_decimals: 0, first_due: now + 10n * DAY,
        interval_secs: 30n * DAY, count: 6, indexation_bps: 0, memo: "e2e",
      },
      "tenant",
    );
    const { state } = await readState(vault);
    const onChain = await view<bigint>(vault, "required_reserve");
    check(requiredReserve(state) === onChain, `engine ${requiredReserve(state)} != chain ${onChain}`);
    return { tx: hash, info: `id ${result}, required ${fmtUsdc(onChain)} (engine = chain)` };
  });

  await step("deploy_excess = engine investable()", async () => {
    const { state } = await readState(vault);
    const amount = investable(state);
    check(amount > 0n, "nothing investable");
    const { hash } = await send(vault, "deploy_excess", { caller: tenant, adapter: mockYield, amount }, "tenant");
    const [liq, req] = await Promise.all([view<bigint>(vault, "liquid"), view<bigint>(vault, "required_reserve")]);
    check(liq === req, `liquid ${liq} != required ${req} after deploying exactly the excess`);
    return { tx: hash, info: `deployed ${fmtUsdc(amount)}, liquid = required = ${fmtUsdc(liq)}` };
  });

  await step("shock CLP +12% (oracle)", async () => {
    const { hash } = await send(mockOracle, "shock", { asset: other("CLP"), bps: 1200 }, "relayer");
    const [liq, req] = await Promise.all([view<bigint>(vault, "liquid"), view<bigint>(vault, "required_reserve")]);
    check(liq < req, "shock did not make the vault short");
    return { tx: hash, info: `short by ${fmtUsdc(req - liq)} (required ${fmtUsdc(req)})` };
  });

  await step("keeper rebalance", async () => {
    const logs = await keeperOnce(vault);
    const r = logs.find((l) => l.action === "rebalance");
    check(r?.result === "ok", `rebalance result: ${r?.result ?? "not attempted"}`);
    check(!logs.some((l) => l.action === "pay"), "keeper paid before due");
    const [liq, req] = await Promise.all([view<bigint>(vault, "liquid"), view<bigint>(vault, "required_reserve")]);
    check(liq >= req, `still short after rebalance: liquid ${liq} < required ${req}`);
    return { tx: r?.txHash, info: `liquid ${fmtUsdc(liq)} >= required ${fmtUsdc(req)}` };
  });

  await step("agent greedy (deploy to 90% of total, haircut = floor) -> LadderBreach", async () => {
    const { state, config } = await readState(vault);
    const total = state.liquid + state.deployed;
    const amount = (total * BigInt(config.max_deploy_bps)) / 10_000n - state.deployed;
    try {
      await send(
        vault,
        "agent_execute",
        {
          p: {
            horizon_secs: config.min_horizon_secs, haircut_bps: config.min_haircut_bps,
            deploy_adapter: mockYield, deploy_amount: amount, recall_adapter: undefined, recall_amount: 0n,
          },
        },
        "agent",
      );
    } catch (e) {
      const c = classifyError(String((e as Error).message));
      check(c.kind === "contract" && c.code === LADDER_BREACH, `expected LadderBreach (#3), got ${JSON.stringify(c)}`);
      return { info: `reverted in simulation with LadderBreach (#3): deploy ${fmtUsdc(amount)} of total ${fmtUsdc(total)}` };
    }
    throw new Error("greedy proposal was accepted");
  });

  const firstDue = (await step("set_time_offset to due (vault + pool)", async () => {
    const { state, config } = await readState(vault);
    const o = state.obligations[0]!;
    const offset = o.firstDue - config.pay_lead_secs - state.now + 60n; // inside the pay window
    const { hash } = await send(vault, "set_time_offset", { caller: address("keeper"), secs: offset }, "keeper"); // demo operator
    await send(mockYield, "set_time_offset", { secs: offset }, "relayer"); // pool admin
    return { tx: hash, value: o.firstDue, info: `+${fmtDays(offset)} days, now = due − 3d + 60s` };
  }))!;

  await step("keeper pay -> Paid event, landlord balance == engine expected", async () => {
    const { state } = await readState(vault);
    const o = state.obligations[0]!;
    const expected = occurrenceUsdc(o, firstDue, state.prices[o.currency]!);
    const before = await view<bigint>(usdc, "balance", { id: landlord });
    const logs = await keeperOnce(vault);
    const p = logs.find((l) => l.action === "pay");
    check(p?.result === "ok" && !!p.txHash, `pay result: ${p?.result ?? "not attempted"}`);
    const after = await view<bigint>(usdc, "balance", { id: landlord });
    check(after - before === expected, `landlord got ${after - before}, engine expected ${expected}`);
    const ev = await paidEvent(vault, p!.txHash!);
    check(ev.id === 0 && ev.k === 0 && ev.usdc === expected && ev.due === firstDue, `Paid event mismatch: ${JSON.stringify(ev, big)}`);
    return { tx: p!.txHash, info: `landlord +${fmtUsdc(expected)} USDC = engine; Paid{id 0, k 0, usdc ${ev.usdc}, price ${ev.price}}` };
  });

  console.log(`\nE2E green in ${((Date.now() - t0) / 1000).toFixed(0)} s. Run \`pnpm demo:reset\` to restore the demo seed.`);
}

const fmtDays = (secs: bigint): string => (Number(secs) / 86_400).toFixed(2);
const big = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

/** Finds the vault's `paid` event emitted by `txHash`. */
async function paidEvent(vault: string, txHash: string) {
  const server = TESTNET_SERVER();
  const tx = await server.getTransaction(txHash);
  if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`pay tx status ${tx.status}`);
  const { events } = await server.getEvents({
    startLedger: tx.ledger,
    endLedger: tx.ledger + 1,
    filters: [{ type: "contract", contractIds: [vault] }],
  });
  const e = events.find((x) => x.txHash === txHash && scValToNative(x.topic[0]!) === "paid");
  check(!!e, "no paid event in the pay transaction");
  const [k, usdcAmt, price, due, paidAt] = scValToNative(e!.value) as [number, bigint, bigint, bigint, bigint];
  return { id: Number(scValToNative(e!.topic[1]!)), k: Number(k), usdc: usdcAmt, price, due, paidAt };
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
