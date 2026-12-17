// Relayer (docs/03 §2): mirror Reflector MAINNET FX prices into the testnet mock oracle.
//   pnpm relayer          loop every 5 min
//   pnpm relayer --once   one pass (used by deploy.ts)
import { pathToFileURL } from "node:url";
import { env } from "./lib/env";
import { other, send, view, viewMainnet } from "./lib/chain";
import { readDeployments, ROOT } from "./lib/deployments";
import { beat } from "./lib/heartbeat";
import { rescale, shouldPush, type Quote } from "./lib/relay";

const INTERVAL_MS = 5 * 60 * 1000;

export interface RelayLog {
  currency: string;
  mainnetPrice: string | null;
  mainnetTs: number | null;
  pushedTx: string | null;
  note?: string;
}

function currencies(): string[] {
  return env("RELAY_CURRENCIES")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

// Last pass of this process, for getOracleSnapshot().
const lastRelay = new Map<string, RelayLog & { at: string }>();

export interface OracleSnapshotRow {
  currency: string;
  /** Price the vault uses (PriceAdapter.price_unchecked), as a decimal string of an integer. */
  price: string;
  decimals: number;
  timestamp: number;
  ageSecs: number;
  /** UI label: mocks must be labelled (AGENTS.md). */
  source: "FX: mock mirroring Reflector mainnet" | "FX: Reflector testnet";
  /** Reflector MAINNET latest record (simulated read), rescaled to `decimals`; null if unavailable. */
  mainnet: { price: string; timestamp: number } | null;
  lastRelay: (RelayLog & { at: string }) | null;
}

/**
 * What /api/oracle exposes (docs/03 §2): per relayed currency, the price the vault would use
 * right now, its age, where it comes from, and this process's last relay result (if any).
 */
export async function getOracleSnapshot(): Promise<OracleSnapshotRow[]> {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json — run pnpm deploy:testnet first");
  const now = Math.floor(Date.now() / 1000);
  const reflector = env("REFLECTOR_FX_MAINNET");
  const srcDec = await viewMainnet<number>(reflector, "decimals").catch(() => null);
  return Promise.all(
    currencies().map(async (cur) => {
      const p = await view<{ price: bigint; decimals: number; timestamp: bigint }>(
        d.contracts.priceAdapter,
        "price_unchecked",
        { currency: cur },
      );
      const ts = Number(p.timestamp);
      let mainnet: OracleSnapshotRow["mainnet"] = null;
      if (srcDec !== null) {
        const recs = await viewMainnet<Quote[] | undefined>(reflector, "prices", { asset: other(cur), records: 1 }).catch(
          () => undefined,
        );
        const top = recs?.[0];
        if (top) mainnet = { price: rescale(top.price, srcDec, p.decimals).toString(), timestamp: Number(top.timestamp) };
      }
      return {
        currency: cur,
        price: p.price.toString(),
        decimals: p.decimals,
        timestamp: ts,
        ageSecs: now - ts,
        source: d.currencySources?.[cur] ? "FX: Reflector testnet" : "FX: mock mirroring Reflector mainnet",
        mainnet,
        lastRelay: lastRelay.get(cur) ?? null,
      } satisfies OracleSnapshotRow;
    }),
  );
}

export async function relayOnce(mockOracle: string): Promise<RelayLog[]> {
  const reflector = env("REFLECTOR_FX_MAINNET");
  const [srcDec, dstDec] = await Promise.all([
    viewMainnet<number>(reflector, "decimals"),
    view<number>(mockOracle, "decimals"),
  ]);
  const out: RelayLog[] = [];
  for (const cur of currencies()) {
    const log: RelayLog = { currency: cur, mainnetPrice: null, mainnetTs: null, pushedTx: null };
    try {
      const recs = await viewMainnet<Quote[] | undefined>(reflector, "prices", { asset: other(cur), records: 1 });
      const top = recs?.[0];
      const mock = await view<Quote | undefined>(mockOracle, "lastprice", { asset: other(cur) });
      if (top) {
        const q = { price: rescale(top.price, srcDec, dstDec), timestamp: top.timestamp };
        log.mainnetPrice = q.price.toString();
        log.mainnetTs = Number(q.timestamp);
        if (shouldPush(q, mock)) {
          const { hash } = await send(
            mockOracle,
            "set_price",
            { asset: other(cur), price: q.price, timestamp: q.timestamp },
            "relayer",
          );
          log.pushedTx = hash;
        } else {
          log.note = "mock already up to date";
        }
      } else {
        log.note = "no mainnet price";
      }
    } catch (e) {
      log.note = `error: ${(e as Error).message.split("\n")[0]}`;
    }
    console.log(JSON.stringify(log));
    lastRelay.set(cur, { ...log, at: new Date().toISOString() });
    out.push(log);
  }
  return out;
}

async function main(): Promise<void> {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json — run pnpm deploy:testnet first");
  const once = process.argv.includes("--once");
  for (;;) {
    // A failed pass is logged and retried next interval; the process keeps running.
    try {
      const logs = await relayOnce(d.contracts.mockOracle);
      const failed = logs.filter((l) => l.note?.startsWith("error"));
      beat(ROOT, "relayer", {
        intervalSecs: INTERVAL_MS / 1000,
        ok: failed.length === 0,
        ...(failed.length ? { note: failed.map((l) => `${l.currency}: ${l.note}`).join("; ").slice(0, 300) } : {}),
      });
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).split("\n")[0] ?? "";
      console.log(`relayer pass failed: ${msg}`);
      beat(ROOT, "relayer", { intervalSecs: INTERVAL_MS / 1000, ok: false, note: msg.slice(0, 300) });
    }
    if (once) {
      console.table(await getOracleSnapshot());
      return;
    }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
