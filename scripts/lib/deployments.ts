// deployments/testnet.json read/write.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Repo root: RENTSTAR_ROOT, else the nearest folder above the cwd holding pnpm-workspace.yaml
 * (works for scripts/ and apps/web, where Next bundles this file and import.meta.url points
 * into .next/), else relative to this file.
 */
function findRoot(): string {
  if (process.env.RENTSTAR_ROOT) return resolve(process.env.RENTSTAR_ROOT);
  for (let dir = process.cwd(); ; ) {
    if (existsSync(resolve(dir, "pnpm-workspace.yaml"))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), "../..");
}

export const ROOT = findRoot();
export const DEPLOYMENTS = resolve(ROOT, "deployments/testnet.json");

export interface Deployments {
  network: "testnet";
  deployedAt: string;
  /** Latest ledger when the deploy started: getEvents scans from here (Day 7). Older files lack it. */
  deployedLedger?: number;
  usdc: string;
  reflectorTestnet: string;
  contracts: {
    mockOracle: string;
    priceAdapter: string;
    vault: string;
    mockYield: string;
  };
  identities: Record<string, string>;
  /** Currencies the PriceAdapter reads from another source than the mock (currency -> oracle id). */
  currencySources?: Record<string, string>;
  seed?: { obligationId: number; firstDue: number; seededAt: string };
  /** Türkiye-mode vault (yield_enabled=false, TRY rent with +31.13 % yearly indexation), written by tr.ts. */
  trVault?: { vault: string; obligationId: number; createdAt: string };
  /** Vault whose rent payee is a Trustless Work escrow (end-to-end evidence), written by tw-evidence.ts. */
  twVault?: { vault: string; escrow: string; obligationId: number; createdAt: string };
}

export function readDeployments(): Deployments | null {
  if (!existsSync(DEPLOYMENTS)) return null;
  return JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) as Deployments;
}

export function writeDeployments(d: Deployments): void {
  mkdirSync(dirname(DEPLOYMENTS), { recursive: true });
  writeFileSync(DEPLOYMENTS, JSON.stringify(d, null, 2) + "\n");
}
