// Server-only: reads a vault through the generated bindings (packages/bindings) and maps it
// to the engine's State. Contract IDs come from deployments/testnet.json (written by deploy.ts).
import "server-only";
import { Account, Address, BASE_FEE, Contract, contract, rpc, scValToNative, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { Client as PriceAdapter } from "price-adapter";
import { Client as Vault, type Config, type Obligation as ChainObligation } from "rentstar-vault";
import type { Obligation, PriceInfo, State } from "@rentstar/engine";
import { readDeployments, type Deployments } from "@rentstar/scripts/deployments";

const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const rpcUrl = () => process.env.TESTNET_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";

export class BadRequest extends Error {}

export function deployments(): Deployments {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json — run pnpm demo:reset");
  return d;
}

/** `?vault=` if it is a valid contract address, else the seeded demo vault. */
export function resolveVault(param: string | null): string {
  if (!param) return deployments().contracts.vault;
  if (!StrKey.isValidContract(param)) throw new BadRequest("vault must be a contract address (C…)");
  return param;
}

const vaultClient = (contractId: string) => new Vault({ contractId, networkPassphrase: NETWORK_PASSPHRASE, rpcUrl: rpcUrl() });
const adapterClient = (contractId: string) =>
  new PriceAdapter({ contractId, networkPassphrase: NETWORK_PASSPHRASE, rpcUrl: rpcUrl() });

export interface VaultSnapshot {
  vault: string;
  config: Config;
  breaker: boolean;
  adapters: string[];
  /** On-chain required_reserve(), or null if it reverted (e.g. StalePrice). */
  requiredOnChain: bigint | null;
  requiredError: string | null;
  obligations: ChainObligation[];
  state: State;
  /** Currencies whose checked price failed (stale/unavailable): `price_unchecked` used instead. */
  stalePrices: string[];
  /** Owner's wallet USDC; null if unreadable. */
  ownerUsdc: bigint | null;
  /** Address allowed to move the demo clock besides the owner (set_demo_operator), or null. */
  demoOperator: string | null;
}

/**
 * In-flight dedupe: the dashboard asks state, stress, proposals and escrows at once and each reads
 * the vault; concurrent calls for one vault share a single read. No TTL: once it settles, the next
 * call reads the chain again (fresh data right after an action).
 */
const inflight = new Map<string, Promise<VaultSnapshot>>();
export function readVault(vault: string): Promise<VaultSnapshot> {
  const hit = inflight.get(vault);
  if (hit) return hit;
  const p = readVaultOnce(vault).finally(() => inflight.delete(vault));
  inflight.set(vault, p);
  return p;
}

async function readVaultOnce(vault: string): Promise<VaultSnapshot> {
  const v = vaultClient(vault);
  const [config, now, obligations, liquid, deployed, breaker, adapters, demoOperator] = await Promise.all([
    v.config().then((t) => t.result),
    v.now().then((t) => t.result),
    v.obligations().then((t) => t.result),
    v.liquid().then((t) => t.result),
    v.deployed().then((t) => t.result),
    v.breaker().then((t) => t.result),
    v.adapters().then((t) => t.result),
    v.demo_operator().then((t) => (t.result as string | undefined) ?? null),
  ]);
  const adapter = adapterClient(config.price_adapter);
  const currencies = [...new Set(obligations.filter((o) => o.status.tag === "Active").map((o) => o.currency))];
  const stalePrices: string[] = [];
  const prices: Record<string, PriceInfo> = {};
  // Second round, all in parallel: on-chain reserve, one price per currency, owner's balance.
  const [required, , ownerUsdc] = await Promise.all([
    v
      .required_reserve()
      .then((t) => ({ value: t.result as bigint | null, error: null as string | null }))
      .catch((e: unknown) => ({ value: null, error: contractError(e) })),
    Promise.all(
      currencies.map(async (c) => {
        try {
          prices[c] = (await adapter.price({ currency: c })).result; // same checked price as the vault
        } catch {
          stalePrices.push(c);
          prices[c] = (await adapter.price_unchecked({ currency: c })).result; // UI still renders (docs/02 §5.3)
        }
      }),
    ),
    tokenBalance(config.usdc, config.owner).catch(() => null),
  ]);
  stalePrices.sort();

  const state: State = {
    now,
    liquid,
    deployed,
    prices,
    obligations: obligations.map(
      (o): Obligation => ({
        id: o.id, currency: o.currency, amountLocal: o.amount_local, localDecimals: o.local_decimals,
        firstDue: o.first_due, intervalSecs: o.interval_secs, count: o.count, paidCount: o.paid_count,
        indexationBps: o.indexation_bps, createdAt: o.created_at, status: o.status.tag,
      }),
    ),
    policy: {
      horizonSecs: config.horizon_secs, haircutBps: config.haircut_bps, buffer: config.buffer,
      maxDeployBps: config.max_deploy_bps, minHaircutBps: config.min_haircut_bps,
    },
  };
  return { vault, config, breaker, adapters, requiredOnChain: required.value, requiredError: required.error, obligations, state, stalePrices, ownerUsdc, demoOperator };
}

const ERRORS: Record<number, string> = { 4: "PriceUnavailable", 5: "StalePrice", 18: "MathOverflow" };

/** "Error(Contract, #5)" -> "StalePrice (#5)"; otherwise the first line. */
export function contractError(e: unknown): string {
  const msg = String((e as { message?: string })?.message ?? e);
  const m = /Error\(Contract, #(\d+)\)/.exec(msg);
  if (!m) return msg.split("\n")[0] ?? msg;
  const code = Number(m[1]);
  return `${ERRORS[code] ?? "ContractError"} (#${code})`;
}

/**
 * Token balance (SEP-41 `balance(id)`) by simulation; no signer, NULL_ACCOUNT source like the SDK's
 * read calls. null if the call fails (e.g. the account has no USDC trustline).
 */
export async function tokenBalance(token: string, id: string): Promise<bigint | null> {
  const tx = new TransactionBuilder(new Account(contract.NULL_ACCOUNT, "0"), { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(token).call("balance", new Address(id).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await new rpc.Server(rpcUrl()).simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim) || !sim.result) return null;
  return scValToNative(sim.result.retval) as bigint;
}
