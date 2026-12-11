// deployments/testnet.json read/write.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const DEPLOYMENTS = resolve(ROOT, "deployments/testnet.json");

export interface Deployments {
  network: "testnet";
  deployedAt: string;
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
}

export function readDeployments(): Deployments | null {
  if (!existsSync(DEPLOYMENTS)) return null;
  return JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) as Deployments;
}

export function writeDeployments(d: Deployments): void {
  mkdirSync(dirname(DEPLOYMENTS), { recursive: true });
  writeFileSync(DEPLOYMENTS, JSON.stringify(d, null, 2) + "\n");
}
