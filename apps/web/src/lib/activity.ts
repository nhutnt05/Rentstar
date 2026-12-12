// Activity feed shapes + pure helpers (tested). Rows come from vault contract events (RPC getEvents,
// decoded with the bindings' parseEvent) and from the keeper's logs/keeper.jsonl.

/** A decoded vault event, JSON-safe (bigint fields as decimal strings). */
export interface EventRow {
  id: string;
  ledger: number;
  /** Ledger close time (ISO, real time: not the vault's demo clock). */
  at: string;
  txHash: string;
  name: string;
  data: Record<string, unknown>;
  /** "keeper" when the keeper log has this tx hash. */
  by?: "keeper";
}

export interface KeeperLogEntry {
  ts: string;
  vault?: string;
  action: "pay" | "rebalance";
  id?: number;
  txHash: string | null;
  result: string;
}

export interface ActivityJson {
  vault: string;
  events: EventRow[];
  /** Keeper attempts that produced no transaction (errors, skips, no-ops), newest last. */
  keeper: KeeperLogEntry[];
}

/**
 * Ledger a getEvents cursor points at. Observed on testnet RPC (2026-12-12), not documented: the
 * cursor is "<TOID>-<n>" and TOID = ledger << 32 | tx << 12 | op (same as Horizon paging tokens).
 * null if the format is different.
 */
export function cursorLedger(cursor: string): number | null {
  const m = /^(\d+)-\d+$/.exec(cursor);
  if (!m) return null;
  return Number(BigInt(m[1]!) >> 32n);
}

/**
 * Keeper log lines for `vault`: entries tagged with it, plus untagged ones (written before Day 7)
 * at or after the deployment time. Bad lines are skipped.
 */
export function keeperEntries(jsonl: string, vault: string, deployedAt?: string): KeeperLogEntry[] {
  const since = deployedAt ? Date.parse(deployedAt) : Number.NaN;
  const out: KeeperLogEntry[] = [];
  for (const line of jsonl.split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as KeeperLogEntry;
      if (e.vault ? e.vault === vault : Number.isFinite(since) && Date.parse(e.ts) >= since) out.push(e);
    } catch {
      /* skip */
    }
  }
  return out;
}

/** Tag events sent by the keeper; keep only keeper attempts without a transaction. */
export function mergeActivity(vault: string, events: EventRow[], keeper: KeeperLogEntry[]): ActivityJson {
  const keeperTx = new Set(keeper.map((k) => k.txHash).filter((h): h is string => !!h));
  return {
    vault,
    events: events.map((e) => (keeperTx.has(e.txHash) ? { ...e, by: "keeper" as const } : e)),
    keeper: keeper.filter((k) => !k.txHash),
  };
}
