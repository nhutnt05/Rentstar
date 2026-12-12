// Keeper (docs/03 §3): pays due rent and rebalances the vault. Permissionless calls, keeper key pays fees.
//   pnpm keeper          loop every KEEPER_INTERVAL_SECS (default 300)
//   pnpm keeper --once   one pass
import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fmtUsdc, send, view } from "./lib/chain";
import { readDeployments, ROOT } from "./lib/deployments";
import { classifyError, isPayable, sleep, withRetry, type ObligationLike } from "./lib/keeper-logic";

const LOG = resolve(ROOT, "logs/keeper.jsonl");

interface LogEntry {
  ts: string;
  /** Vault the entry is about (Day 7: the activity feed filters the shared log by vault). */
  vault?: string;
  action: "pay" | "rebalance";
  id?: number;
  txHash: string | null;
  result: string;
}

function record(e: Omit<LogEntry, "ts">): LogEntry {
  const entry = { ts: new Date().toISOString(), ...e };
  mkdirSync(resolve(ROOT, "logs"), { recursive: true });
  appendFileSync(LOG, JSON.stringify(entry) + "\n");
  console.log(JSON.stringify(entry));
  return entry;
}

/** Simulates then submits; NotDue/AlreadyCompleted → no-op; transient errors retried (max 3). */
async function submit(action: LogEntry["action"], vault: string, args: Record<string, unknown>, id?: number): Promise<LogEntry> {
  const fn = action === "pay" ? "pay" : "rebalance";
  try {
    const { hash } = await withRetry(() => send(vault, fn, args, "keeper"));
    return record({ action, vault, ...(id !== undefined ? { id } : {}), txHash: hash, result: "ok" });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    const c = classifyError(msg);
    const result =
      c.kind === "noop" ? `noop (contract #${c.code})` : c.kind === "contract" ? `error (contract #${c.code})` : `error: ${msg.split("\n")[0]}`;
    return record({ action, vault, ...(id !== undefined ? { id } : {}), txHash: null, result });
  }
}

export async function keeperOnce(vault: string): Promise<LogEntry[]> {
  const out: LogEntry[] = [];
  const cfg = await withRetry(() => view<{ pay_lead_secs: bigint }>(vault, "config"));
  const obligations = await withRetry(() => view<ObligationLike[]>(vault, "obligations"));

  // 1. Pay every due occurrence (an obligation may have several overdue ones).
  for (const o of obligations) {
    let cur = o;
    while (isPayable(cur, await view<bigint>(vault, "now"), cfg.pay_lead_secs)) {
      const e = await submit("pay", vault, { id: cur.id }, cur.id);
      out.push(e);
      if (e.result !== "ok") break;
      const next = await view<ObligationLike | undefined>(vault, "obligation", { id: cur.id });
      if (!next) break;
      cur = next;
    }
  }

  // 2. Rebalance only when it would do something (liquid < required).
  try {
    const [liquid, required] = await Promise.all([
      withRetry(() => view<bigint>(vault, "liquid")),
      withRetry(() => view<bigint>(vault, "required_reserve")),
    ]);
    if (liquid < required) {
      console.log(`short by ${fmtUsdc(required - liquid)} USDC -> rebalance`);
      out.push(await submit("rebalance", vault, {}));
    } else {
      console.log(`ladder ok: liquid ${fmtUsdc(liquid)} >= required ${fmtUsdc(required)} (rebalance skipped)`);
    }
  } catch (e) {
    // e.g. StalePrice: required_reserve reverts until the relayer pushes a fresh price.
    out.push(record({ action: "rebalance", vault, txHash: null, result: `skipped: ${String((e as Error).message).split("\n")[0]}` }));
  }
  return out;
}

async function main(): Promise<void> {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json — run pnpm deploy:testnet first");
  const once = process.argv.includes("--once");
  const every = Number(process.env.KEEPER_INTERVAL_SECS ?? 300) * 1000;
  for (;;) {
    await keeperOnce(d.contracts.vault);
    if (once) return;
    await sleep(every);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
