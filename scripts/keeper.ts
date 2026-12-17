// Keeper (docs/03 §3): pays due rent and rebalances the vault. Permissionless calls, keeper key pays fees.
//   pnpm keeper          loop every KEEPER_INTERVAL_SECS (default 300)
//   pnpm keeper --once   one pass
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fmtUsdc, send, view } from "./lib/chain";
import { readDeployments, ROOT } from "./lib/deployments";
import { beat } from "./lib/heartbeat";
import { ALERT_REPEAT_SECS_DEFAULT, alertDecision, alertText, sendTelegram, type AlertState } from "./lib/alert-logic";
import {
  classifyError,
  HEARTBEAT_SECS_DEFAULT,
  isPayable,
  lastRebalanceMs,
  nextDue,
  rebalanceReason,
  sleep,
  withRetry,
  type ObligationLike,
} from "./lib/keeper-logic";

const LOG = resolve(ROOT, "logs/keeper.jsonl");
const ALERTS = resolve(ROOT, "logs/alerts.json");

/**
 * Telegram shortfall alert (docs/03 §3, Day 11). Off unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID
 * are set. Called after the rebalance with the vault's views; never throws (an alert must not stop
 * the keeper from paying rent).
 */
async function maybeAlert(vault: string, liquid: bigint, required: bigint): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat) return;
  try {
    const prev: AlertState = existsSync(ALERTS) ? JSON.parse(readFileSync(ALERTS, "utf8")) : {};
    const repeat = Number(process.env.ALERT_REPEAT_SECS ?? ALERT_REPEAT_SECS_DEFAULT);
    const { send: go, next } = alertDecision(prev, vault, liquid < required, Date.now(), repeat);
    if (go) {
      const fresh = await withRetry(() => view<ObligationLike[]>(vault, "obligations")); // after this pass's payments
      const dues = fresh.map(nextDue).filter((d): d is bigint => d !== null);
      const nextDueSecs = dues.length ? dues.reduce((a, b) => (b < a ? b : a)) : null;
      await sendTelegram(token, chat, alertText({ vault, liquid, required, nextDueSecs, appUrl: process.env.APP_URL?.trim() }));
      console.log(`telegram alert sent: short by ${fmtUsdc(required - liquid)} USDC`);
    }
    if (next !== prev) {
      mkdirSync(resolve(ROOT, "logs"), { recursive: true });
      writeFileSync(ALERTS, JSON.stringify(next, null, 2) + "\n");
    }
  } catch (e) {
    console.log(`telegram alert failed: ${String((e as Error)?.message ?? e).split("\n")[0]}`);
  }
}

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
    // rebalance is forced: its no-op path only extends TTL, which the SDK classes as a read call.
    const { hash } = await withRetry(() => send(vault, fn, args, "keeper", [], { force: fn === "rebalance" }));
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

  // 2. Rebalance when short, and once per KEEPER_HEARTBEAT_SECS anyway: a sent rebalance extends
  //    the TTL of the vault instance and every active obligation (docs/02 §5.1, Day 10).
  try {
    const [liquid, required] = await Promise.all([
      withRetry(() => view<bigint>(vault, "liquid")),
      withRetry(() => view<bigint>(vault, "required_reserve")),
    ]);
    const lines = existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n").filter(Boolean) : [];
    const every = Number(process.env.KEEPER_HEARTBEAT_SECS ?? HEARTBEAT_SECS_DEFAULT);
    const why = rebalanceReason(liquid, required, lastRebalanceMs(lines, vault), Date.now(), every);
    if (why === "short") {
      console.log(`short by ${fmtUsdc(required - liquid)} USDC -> rebalance`);
      out.push(await submit("rebalance", vault, {}));
      // Still short after recalling from yield (the contract emitted TopUpRequired): tell the tenant.
      const [l2, r2] = await Promise.all([withRetry(() => view<bigint>(vault, "liquid")), withRetry(() => view<bigint>(vault, "required_reserve"))]);
      await maybeAlert(vault, l2, r2);
    } else if (why === "heartbeat") {
      console.log(`ladder ok; TTL heartbeat (every ${every} s) -> rebalance`);
      out.push(await submit("rebalance", vault, {}));
    } else {
      console.log(`ladder ok: liquid ${fmtUsdc(liquid)} >= required ${fmtUsdc(required)} (rebalance skipped)`);
    }
    if (why !== "short") await maybeAlert(vault, liquid, required); // covered: resets the alert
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
  // Main demo vault and the Türkiye-mode vault (sandbox vaults run on demand via /api/demo/keeper).
  const vaults = [d.contracts.vault, d.trVault?.vault].filter((v): v is string => Boolean(v));
  for (;;) {
    // One failing vault or RPC hiccup must not kill the loop: log it, beat "error", retry next pass.
    const errors: string[] = [];
    for (const v of vaults) {
      try {
        await keeperOnce(v);
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).split("\n")[0] ?? "";
        errors.push(`${v.slice(0, 6)}: ${msg}`);
        console.log(`keeper pass failed for ${v}: ${msg}`);
      }
    }
    beat(ROOT, "keeper", { intervalSecs: every / 1000, ok: errors.length === 0, ...(errors.length ? { note: errors.join("; ").slice(0, 300) } : {}) });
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
