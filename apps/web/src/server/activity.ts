// Server-only: vault events via RPC getEvents (incremental, cached per vault) + logs/keeper.jsonl.
//
// RPC facts (developers.stellar.org getEvents, quoted Day 7): limit 1–10000; startLedger below the
// node's oldest ledger is an error; events come in ascending id; dedupe by id. Observed on testnet,
// not documented: one request scans ~10,000 ledgers, so an EMPTY page does not mean the end — follow
// the cursor until it reaches latestLedger.
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rpc } from "@stellar/stellar-sdk";
import { Client as Vault } from "rentstar-vault";
import { ROOT } from "@rentstar/scripts/deployments";
import { cursorLedger, keeperEntries, mergeActivity, type ActivityJson, type EventRow } from "@/lib/activity";
import { deployments } from "./vault";

const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const rpcUrl = () => process.env.TESTNET_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";
const LIMIT = 1000;
const MAX_PAGES = 16; // a full 7-day retention window is ~12 pages
/** The retention window slides while we scan: start a little after the node's oldest ledger. */
const OLDEST_MARGIN = 120;

interface Cache {
  rows: EventRow[];
  ids: Set<string>;
  cursor: string | null;
}
const caches = new Map<string, Cache>();
const inflight = new Map<string, Promise<EventRow[]>>();

const jsonSafe = (v: unknown): Record<string, unknown> =>
  JSON.parse(JSON.stringify(v ?? {}, (_k, x) => (typeof x === "bigint" ? x.toString() : x))) as Record<string, unknown>;

async function scan(vault: string, startHint?: number): Promise<EventRow[]> {
  const server = new rpc.Server(rpcUrl());
  const decoder = new Vault({ contractId: vault, networkPassphrase: NETWORK_PASSPHRASE, rpcUrl: rpcUrl() });
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [vault] }];
  let c = caches.get(vault);
  let req: rpc.Api.GetEventsRequest;
  if (c?.cursor) {
    req = { cursor: c.cursor, filters, limit: LIMIT };
  } else {
    const h = await server.getHealth();
    const start = Math.min(Math.max(startHint ?? 0, h.oldestLedger + OLDEST_MARGIN), h.latestLedger);
    c = { rows: [], ids: new Set(), cursor: null };
    req = { startLedger: start, filters, limit: LIMIT };
  }
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = await server.getEvents(req);
    for (const e of r.events) {
      if (c.ids.has(e.id)) continue;
      c.ids.add(e.id);
      let name = "Unknown";
      let data: Record<string, unknown> = {};
      try {
        const p = decoder.parseEvent(e.topic, e.value);
        if (p) ({ name, data } = { name: p.name, data: jsonSafe(p.data) });
      } catch {
        /* unknown event shape: keep the row, name "Unknown" */
      }
      c.rows.push({ id: e.id, ledger: e.ledger, at: e.ledgerClosedAt, txHash: e.txHash, name, data });
    }
    c.cursor = r.cursor;
    const at = cursorLedger(r.cursor);
    const reachedTip = at === null ? r.events.length < LIMIT : at >= r.latestLedger;
    if (reachedTip && r.events.length < LIMIT) break;
    req = { cursor: r.cursor, filters, limit: LIMIT };
  }
  caches.set(vault, c);
  return c.rows;
}

/** All events of `vault` (cached; each call only reads what is new). Retries once from scratch. */
export function vaultEvents(vault: string): Promise<EventRow[]> {
  const running = inflight.get(vault);
  if (running) return running;
  const d = deployments();
  const hint = vault === d.contracts.vault ? d.deployedLedger : undefined;
  const p = scan(vault, hint)
    .catch(() => {
      caches.delete(vault); // e.g. the cursor fell out of the retention window: rescan
      return scan(vault, hint);
    })
    .finally(() => inflight.delete(vault));
  inflight.set(vault, p);
  return p;
}

export async function readActivity(vault: string): Promise<ActivityJson> {
  const d = deployments();
  const file = resolve(ROOT, "logs/keeper.jsonl");
  const log = existsSync(file) ? readFileSync(file, "utf8") : "";
  const keeper = keeperEntries(log, vault, vault === d.contracts.vault ? d.deployedAt : undefined);
  return mergeActivity(vault, await vaultEvents(vault), keeper);
}
