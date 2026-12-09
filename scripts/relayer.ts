// Relayer (docs/03 §2): mirror Reflector MAINNET FX prices into the testnet mock oracle.
//   pnpm relayer          loop every 5 min
//   pnpm relayer --once   one pass (used by deploy.ts)
import { pathToFileURL } from "node:url";
import { env } from "./lib/env.js";
import { other, send, view, viewMainnet } from "./lib/chain.js";
import { readDeployments } from "./lib/deployments.js";
import { rescale, shouldPush, type Quote } from "./lib/relay.js";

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
    out.push(log);
  }
  return out;
}

async function main(): Promise<void> {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json — run pnpm deploy:testnet first");
  const once = process.argv.includes("--once");
  for (;;) {
    await relayOnce(d.contracts.mockOracle);
    if (once) return;
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
