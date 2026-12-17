// Demo controls (docs/03 §5 /api/demo/*, docs/04 /app demo panel). Signs ONLY as relayer (mock
// oracle + mock pool admin) and keeper (vault demo operator, keeper calls). Never admin/tenant/landlord.
import { readDeployments, type Deployments } from "./lib/deployments";
import { fmtUsdc, other, retryBusy, send, simulateError, view } from "./lib/chain";
import { address } from "./lib/env";
import { ladderProbeAmounts, ladderProbeResult, planOffset, type DueLike, type TimeTarget } from "./lib/demo-logic";
import { keeperOnce } from "./keeper";

export interface DemoResult {
  ok: boolean;
  message: string;
  txs: { label: string; hash: string }[];
}

function deployed(): Deployments {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json — run pnpm demo:reset");
  return d;
}

// One demo action at a time: relayer/keeper txs from parallel clicks would race on sequence numbers.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

/** Shock a mock-sourced currency by `bps` (MockSep40Oracle.shock, relayer = oracle admin). */
export function demoShock(currency: string, bps: number): Promise<DemoResult> {
  return serial(async () => {
    const d = deployed();
    if (d.currencySources?.[currency]) {
      return { ok: false, message: `${currency} comes from Reflector testnet, not the mock: it cannot be shocked.`, txs: [] };
    }
    const { hash } = await send(d.contracts.mockOracle, "shock", { asset: other(currency), bps }, "relayer");
    const sign = bps >= 0 ? "+" : "";
    return { ok: true, message: `${currency} price ${sign}${bps / 100}% on the mock oracle.`, txs: [{ label: "shock", hash }] };
  });
}

/**
 * Move a vault's demo clock (keeper = its demo operator). For the seeded main vault the mock pool's
 * clock (relayer = pool admin) moves too. The pool is shared, so a visitor's sandbox vault moves only
 * its own clock: its yield then accrues on the pool's slower clock, which never breaks the ladder.
 */
export function demoTime(target: TimeTarget, vaultId?: string): Promise<DemoResult> {
  return serial(async () => {
    const d = deployed();
    const vault = vaultId ?? d.contracts.vault;
    const isMain = vault === d.contracts.vault;
    const [offset, now, cfg, obligations, operator] = await Promise.all([
      view<bigint>(vault, "time_offset"),
      view<bigint>(vault, "now"),
      view<{ pay_lead_secs: bigint; demo_mode: boolean }>(vault, "config"),
      view<DueLike[]>(vault, "obligations"),
      view<string | undefined>(vault, "demo_operator"),
    ]);
    if (!cfg.demo_mode) return { ok: false, message: "This vault was created without demo mode: its clock cannot move.", txs: [] };
    if (operator !== address("keeper")) {
      return { ok: false, message: "Turn on the demo clock first: the owner signs set_demo_operator(keeper) once.", txs: [] };
    }
    const plan = planOffset(target, { offset, now, payLead: cfg.pay_lead_secs, obligations });
    if (!plan) return { ok: true, message: "Already in the pay window (or nothing scheduled): run the keeper.", txs: [] };
    const txs: DemoResult["txs"] = [];
    const v = await send(vault, "set_time_offset", { caller: address("keeper"), secs: plan.offset }, "keeper");
    txs.push({ label: "vault clock", hash: v.hash });
    if (!isMain) return { ok: true, message: `Vault clock moved ${plan.note}.`, txs };
    try {
      const p = await send(d.contracts.mockYield, "set_time_offset", { secs: plan.offset }, "relayer");
      txs.push({ label: "pool clock", hash: p.hash });
    } catch (e) {
      return { ok: false, message: `Vault clock moved (${plan.note}) but the pool clock failed: ${String((e as Error).message).split("\n")[0]}`, txs };
    }
    return { ok: true, message: `Vault and pool clocks moved ${plan.note}.`, txs };
  });
}

/** One keeper pass on `vaultId` (default: main vault), same code as `pnpm keeper --once`. */
export function demoKeeper(vaultId?: string): Promise<DemoResult> {
  return serial(async () => {
    const entries = await keeperOnce(vaultId ?? deployed().contracts.vault);
    const txs = entries.filter((e) => e.txHash).map((e) => ({ label: e.action + (e.id !== undefined ? ` #${e.id}` : ""), hash: e.txHash! }));
    const message = entries.length ? entries.map((e) => `${e.action}${e.id !== undefined ? ` #${e.id}` : ""}: ${e.result}`).join("; ") : "Nothing to do: no payment due, reserve covered.";
    return { ok: entries.every((e) => e.result === "ok" || e.result.startsWith("noop")), message, txs };
  });
}

/**
 * Ladder check for the judge tour: simulate the OWNER's withdraw() of everything liquid, then of
 * the excess only. No key is used and nothing is sent: RPC runs the vault code on the real state.
 */
export async function demoLadderCheck(vaultId?: string): Promise<DemoResult> {
  const vault = vaultId ?? deployed().contracts.vault;
  const liquid = await retryBusy(() => view<bigint>(vault, "liquid"));
  const reserve = await retryBusy(() => view<bigint>(vault, "required_reserve"));
  const { all, excess } = ladderProbeAmounts(liquid, reserve);
  const allError = all === null ? undefined : await simulateError(vault, "withdraw", { amount: all });
  const excessError = allError && excess !== null ? await simulateError(vault, "withdraw", { amount: excess }) : undefined;
  return { ...ladderProbeResult({ liquid, reserve, allError, excessError }, fmtUsdc), txs: [] };
}

/** Pause or unpause the mock yield pool (relayer = pool admin). */
export function demoPool(paused: boolean): Promise<DemoResult> {
  return serial(async () => {
    const { mockYield } = deployed().contracts;
    const { hash } = await send(mockYield, paused ? "pause" : "unpause", {}, "relayer");
    return { ok: true, message: paused ? "Yield pool paused: recalls from it now fail." : "Yield pool unpaused.", txs: [{ label: paused ? "pause" : "unpause", hash }] };
  });
}

export const poolPaused = (): Promise<boolean> => view<boolean>(deployed().contracts.mockYield, "is_paused");
