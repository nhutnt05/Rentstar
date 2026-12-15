// Pure helpers for `pnpm evidence` (Day 11 feature 4): picks verifiable on-chain facts out of the
// local logs, for the public /verify page. Only transaction hashes, contract ids, names and counts:
// everything here is already public on the ledger. Nothing is invented: a claim with no log line
// has no entry and the page says "no evidence yet".

export interface AgentEvidence {
  ts: string;
  vault: string;
  kind: "safe" | "greedy";
  /** "reverted" = the contract refused it on chain; "success" = executed. */
  status: "reverted" | "success";
  errorName: string | null;
  hash: string;
}

export interface KeeperEvidence {
  ts: string;
  vault: string | null;
  action: "pay" | "rebalance";
  hash: string;
}

export interface SmokeEvidence {
  ts: string;
  vault: string;
  passed: number;
  total: number;
  functions: number;
  secs: number;
}

export interface Evidence {
  generatedAt: string;
  agent: AgentEvidence[];
  keeper: KeeperEvidence[];
  smoke: SmokeEvidence | null;
}

const HASH = /^[0-9a-f]{64}$/;

function parseLines(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line);
      if (v && typeof v === "object") out.push(v as Record<string, unknown>);
    } catch {
      // a torn last line while a process is writing: skip it
    }
  }
  return out;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * Agent proposals that reached the chain: greedy ones the contract reverted (onChain: true, so the
 * failed transaction exists) and safe ones that executed. Newest first.
 */
export function agentEvidence(text: string): AgentEvidence[] {
  const rows: AgentEvidence[] = [];
  for (const l of parseLines(text)) {
    const hash = str(l.hash);
    const kind = l.kind === "safe" || l.kind === "greedy" ? l.kind : null;
    if (!hash || !HASH.test(hash) || !kind) continue;
    if (l.status === "reverted" && l.onChain === true) {
      rows.push({ ts: str(l.ts) ?? "", vault: str(l.vault) ?? "", kind, status: "reverted", errorName: str(l.errorName), hash });
    } else if (l.status === "success") {
      rows.push({ ts: str(l.ts) ?? "", vault: str(l.vault) ?? "", kind, status: "success", errorName: null, hash });
    }
  }
  return rows.sort((a, b) => b.ts.localeCompare(a.ts));
}

/** Keeper transactions that succeeded, newest first, at most `max` of each action. */
export function keeperEvidence(text: string, max = 6): KeeperEvidence[] {
  const pays: KeeperEvidence[] = [];
  const rebalances: KeeperEvidence[] = [];
  for (const l of parseLines(text)) {
    const hash = str(l.txHash);
    if (!hash || !HASH.test(hash) || l.result !== "ok") continue;
    const row = { ts: str(l.ts) ?? "", vault: str(l.vault), hash };
    if (l.action === "pay") pays.push({ ...row, action: "pay" });
    else if (l.action === "rebalance") rebalances.push({ ...row, action: "rebalance" });
  }
  const newest = (a: KeeperEvidence, b: KeeperEvidence) => b.ts.localeCompare(a.ts);
  return [...pays.sort(newest).slice(0, max), ...rebalances.sort(newest).slice(0, max)].sort(newest);
}

/** The last `pnpm smoke` summary, or null if absent or malformed. */
export function smokeEvidence(text: string | null): SmokeEvidence | null {
  if (!text) return null;
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
    const [passed, total, functions, secs] = [num(j.passed), num(j.total), num(j.functions), num(j.secs)];
    const ts = str(j.ts);
    const vault = str(j.vault);
    if (passed === null || total === null || functions === null || secs === null || !ts || !vault) return null;
    return { ts, vault, passed, total, functions, secs };
  } catch {
    return null;
  }
}
