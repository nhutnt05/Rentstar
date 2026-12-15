// Server-only: data for the public /verify page (Day 11 feature 4). Two sources, both checkable by
// anyone on the explorer:
//  - deployments/evidence.json: transaction hashes picked from the logs by `pnpm evidence`
//    (agent proposals the contract reverted, keeper payments and heartbeats, last smoke run);
//  - live chain reads: liquid vs required_reserve and the contract instance TTL of each vault.
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rpc, xdr } from "@stellar/stellar-sdk";
import { ROOT } from "@rentstar/scripts/deployments";
import type { Evidence } from "@rentstar/scripts/lib/evidence-logic";
import { knownVaults } from "./receipt";
import { deployments, readVault } from "./vault";

const rpcUrl = () => process.env.TESTNET_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";

export interface LiveVault {
  label: string;
  vault: string;
  liquid: bigint | null;
  required: bigint | null;
  breaker: boolean | null;
  /** Config horizon in whole days, null if unreadable. */
  horizonDays: number | null;
  /** Ledger until which the contract instance (and its code) stays live; null if unreadable. */
  liveUntil: number | null;
  error: string | null;
}

export interface VerifyData {
  evidence: Evidence | null;
  /** Read time (ms), for "is this payment still inside the RPC event window". */
  readAt: number;
  latestLedger: number | null;
  vaults: LiveVault[];
  /** Vaults of the current deployment, demo and sandbox: receipts can be issued for their payments. */
  known: string[];
  contracts: { label: string; id: string; mock: boolean }[];
}

function readEvidence(): Evidence | null {
  const f = resolve(ROOT, "deployments/evidence.json");
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, "utf8")) as Evidence;
  } catch {
    return null;
  }
}

/**
 * Instance TTL. SDK 17.5 `rpc.Server.getContractData(contract, key, durability)` returns
 * `Api.LedgerEntryResult` with `liveUntilLedgerSeq` (lib/esm/rpc/server.d.ts, api.d.ts); the instance
 * entry's key is `ScVal::LedgerKeyContractInstance`, persistent durability.
 */
async function instanceLiveUntil(server: rpc.Server, id: string): Promise<number | null> {
  const r = await server.getContractData(id, xdr.ScVal.scvLedgerKeyContractInstance(), rpc.Durability.Persistent);
  return r.liveUntilLedgerSeq ?? null;
}

async function live(server: rpc.Server, label: string, vault: string): Promise<LiveVault> {
  const [snap, ttl] = await Promise.allSettled([readVault(vault), instanceLiveUntil(server, vault)]);
  const s = snap.status === "fulfilled" ? snap.value : null;
  return {
    label,
    vault,
    liquid: s ? s.state.liquid : null,
    required: s ? s.requiredOnChain : null,
    breaker: s ? s.breaker : null,
    horizonDays: s ? Number(s.config.horizon_secs / 86_400n) : null,
    liveUntil: ttl.status === "fulfilled" ? ttl.value : null,
    error: snap.status === "rejected" ? String((snap.reason as Error)?.message ?? snap.reason).split("\n")[0] : null,
  };
}

export async function readVerify(): Promise<VerifyData> {
  const d = deployments();
  const server = new rpc.Server(rpcUrl());
  const targets: [string, string][] = [["Demo vault (Chile, CLP)", d.contracts.vault]];
  if (d.trVault) targets.push(["Türkiye vault (TRY)", d.trVault.vault]);
  const [latest, ...vaults] = await Promise.all([
    server.getLatestLedger().then((l) => l.sequence).catch(() => null),
    ...targets.map(([label, v]) => live(server, label, v)),
  ]);
  return {
    evidence: readEvidence(),
    readAt: Date.now(),
    latestLedger: latest,
    vaults,
    known: knownVaults(),
    contracts: [
      { label: "Rentstar vault (demo)", id: d.contracts.vault, mock: false },
      ...(d.trVault ? [{ label: "Rentstar vault (Türkiye)", id: d.trVault.vault, mock: false }] : []),
      { label: "Price adapter (Reflector + staleness checks)", id: d.contracts.priceAdapter, mock: false },
      { label: "FX oracle mirroring Reflector mainnet (mock)", id: d.contracts.mockOracle, mock: true },
      { label: "Yield pool (mock)", id: d.contracts.mockYield, mock: true },
      { label: "Reflector FX oracle (testnet)", id: d.reflectorTestnet, mock: false },
      { label: "USDC (Circle, testnet SAC)", id: d.usdc, mock: false },
    ],
  };
}
