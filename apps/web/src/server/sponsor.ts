// Server-only fee sponsoring for passkey smart accounts (docs/03 §5, docs/09 §4, Day 9 / P4).
// A smart account cannot be a transaction source, so the RELAYER key (already held by the web
// server, next.config.ts) is the source and fee payer; the browser sends only the host function
// and the auth entries the passkey signed. Allow-list: deploy of the smart-account WASM, and
// deposit / withdraw / add_obligation / set_demo_operator(keeper) on a vault created here for a
// passkey owner. Any auth entry for the source account is refused, so the relayer never authorises
// anything but the fee.
// Self-serve sandbox (docs/10 §7): vaults are also created for Freighter (G…) owners; those owners
// sign and pay their own transactions, the server only deploys + inits and hands out test USDC.
import "server-only";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { Address, nativeToScVal, Operation, rpc, scValToNative, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { keypair } from "@rentstar/scripts/lib/env";
import { ROOT } from "@rentstar/scripts/deployments";
import { SMART_ACCOUNT_WASM_HASH, SPONSORED_VAULT_FNS } from "@/lib/passkeyConfig";
import { BadRequest, deployments, tokenBalance } from "./vault";

const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const rpcUrl = () => process.env.TESTNET_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";
const server = () => new rpc.Server(rpcUrl());
/** Max fee the relayer pays for one sponsored tx: 10 XLM. */
const MAX_FEE_STROOPS = 100_000_000n;

// Keys must stay sorted: a Soroban ScMap is ordered by key (Config field order does not matter).
// ---- registry of sandbox vaults (owner smart account or G-account -> vault) ------------------

const REGISTRY = resolve(ROOT, "logs/passkey-vaults.json");
/** `deployment` = the main demo vault id when the entry was made: a redeploy (pnpm demo:reset) gets a
 *  new price adapter/oracle, so vaults made for an older deployment are stale and ignored. */
type Entry = { vault: string; createdAt: string; funded?: string; deployment?: string };
type Registry = Record<string, Entry>;

function readRegistry(): Registry {
  try {
    return existsSync(REGISTRY) ? (JSON.parse(readFileSync(REGISTRY, "utf8")) as Registry) : {};
  } catch {
    return {};
  }
}

/** Sandbox vaults of the current deployment only. */
export function registry(): Registry {
  const current = deployments().contracts.vault;
  return Object.fromEntries(Object.entries(readRegistry()).filter(([, e]) => e.deployment === current));
}
function saveRegistry(r: Registry) {
  mkdirSync(resolve(ROOT, "logs"), { recursive: true });
  writeFileSync(REGISTRY, JSON.stringify(r, null, 2));
}
/** Vault created here for a visitor (passkey or Freighter owner). */
export const isSandboxVault = (vault: string) => Object.values(registry()).some((e) => e.vault === vault);
/** Sponsored calls only for vaults owned by a smart account (a G-owner pays its own fees). */
const isPasskeyVault = (vault: string) => Object.entries(registry()).some(([owner, e]) => e.vault === vault && StrKey.isValidContract(owner));

// ---- validation (pure, tested) ----------------------------------------------------------------

export type Sponsorable =
  | { kind: "deploy-account"; wasmHash: string }
  | { kind: "vault-call"; contract: string; fn: string };

/** Classifies a host function + auth entries, or throws BadRequest if it may not be sponsored. */
export function classify(
  func: xdr.HostFunction,
  auth: xdr.SorobanAuthorizationEntry[],
  accountWasmHash = SMART_ACCOUNT_WASM_HASH,
  /** The keeper public key: the only demo operator a sponsored set_demo_operator may name. */
  keeper?: string,
): Sponsorable {
  for (const a of auth) {
    if (a.credentials.type === "sorobanCredentialsSourceAccount") throw new BadRequest("source-account auth entries are not sponsored");
  }
  switch (func.type) {
    case "hostFunctionTypeCreateContractV2": {
      const exe = func.createContractV2.executable;
      if (exe.type !== "contractExecutableWasm") throw new BadRequest("only WASM deploys");
      const hash = exe.wasmHash.toXDR("hex");
      if (hash !== accountWasmHash) throw new BadRequest("only the smart-account WASM can be deployed");
      return { kind: "deploy-account", wasmHash: hash };
    }
    case "hostFunctionTypeInvokeContract": {
      const ic = func.invokeContract;
      const contract = Address.fromScAddress(ic.contractAddress).toString();
      const fn = ic.functionName.toString();
      if (!(SPONSORED_VAULT_FNS as readonly string[]).includes(fn)) throw new BadRequest(`function ${fn} is not sponsored`);
      if (fn === "set_demo_operator") {
        const [arg] = ic.args;
        let named: string | null = null;
        try {
          named = arg ? Address.fromScVal(arg).toString() : null; // throws for None (scvVoid) or a non-address
        } catch {
          /* not an address */
        }
        if (!keeper || named !== keeper || ic.args.length !== 1) throw new BadRequest("set_demo_operator is sponsored only with the Rentstar keeper as operator");
      }
      return { kind: "vault-call", contract, fn };
    }
    default:
      throw new BadRequest("host function not sponsored");
  }
}

// ---- submission with the relayer key ------------------------------------------------------------

let queue: Promise<unknown> = Promise.resolve();
/** One relayer submission at a time (sequence number). */
function serial<T>(f: () => Promise<T>): Promise<T> {
  const run = queue.then(f);
  queue = run.catch(() => undefined);
  return run;
}

export interface Submitted {
  hash: string;
  status: "SUCCESS" | "FAILED";
  /** Decoded return value (bigint as string in JSON). */
  result: unknown;
}

async function submitOp(op: xdr.Operation): Promise<Submitted> {
  return serial(async () => {
    const kp = keypair("relayer");
    const s = server();
    const account = await s.getAccount(kp.publicKey());
    const tx = new TransactionBuilder(account, { fee: "100", networkPassphrase: NETWORK_PASSPHRASE }).addOperation(op).setTimeout(60).build();
    // Simulation runs in enforcing mode when auth entries are present: a bad passkey signature fails here.
    const prepared = await s.prepareTransaction(tx);
    if (BigInt(prepared.fee) > MAX_FEE_STROOPS) throw new BadRequest(`fee ${prepared.fee} stroops above the sponsor cap`);
    prepared.sign(kp);
    const sent = await s.sendTransaction(prepared);
    if (sent.status === "ERROR") throw new Error(`sendTransaction ERROR: ${sent.errorResult?.toXDR("base64") ?? "unknown"}`);
    const r = await s.pollTransaction(sent.hash, { attempts: 30 });
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { hash: sent.hash, status: "SUCCESS", result: r.returnValue ? scValToNative(r.returnValue) : null };
    }
    return { hash: sent.hash, status: "FAILED", result: null };
  });
}

/** Sponsors a passkey-signed call (deploy of a smart account, or a call on its passkey vault). */
export async function sponsor(funcB64: string, authB64: string[]): Promise<Submitted & { kind: Sponsorable["kind"] }> {
  let func: xdr.HostFunction;
  let auth: xdr.SorobanAuthorizationEntry[];
  try {
    func = xdr.HostFunction.fromXdr(funcB64, "base64");
    auth = authB64.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64"));
  } catch {
    throw new BadRequest("func / auth are not valid XDR");
  }
  const c = classify(func, auth, SMART_ACCOUNT_WASM_HASH, keypair("keeper").publicKey());
  if (c.kind === "vault-call" && !isPasskeyVault(c.contract)) throw new BadRequest("only calls on a passkey owner's vault are sponsored");
  const r = await submitOp(Operation.invokeHostFunction({ func, auth }));
  return { ...r, kind: c.kind };
}

// ---- vault for a passkey owner -------------------------------------------------------------------

let vaultWasmHash: Buffer | null = null;
async function mainVaultWasmHash(): Promise<Buffer> {
  if (!vaultWasmHash) {
    const wasm = await server().getContractWasmByContractId(deployments().contracts.vault);
    vaultWasmHash = createHash("sha256").update(wasm).digest();
  }
  return vaultWasmHash;
}

/** The smart account's code hash (hex), or null if `id` is not a deployed contract. */
async function codeHash(id: string): Promise<string | null> {
  try {
    const wasm = await server().getContractWasmByContractId(id);
    return createHash("sha256").update(wasm).digest("hex");
  } catch {
    return null;
  }
}

/** True for a G-account that exists on testnet, or any C-address (a contract is not an account). */
export async function accountExists(owner: string): Promise<boolean> {
  if (!StrKey.isValidEd25519PublicKey(owner)) return StrKey.isValidContract(owner);
  try {
    await server().getAccount(owner);
    return true;
  } catch {
    return false;
  }
}

/** Owner a sandbox vault may be created for: a deployed smart account, or a funded G-account. */
export async function assertSandboxOwner(owner: string) {
  if (StrKey.isValidEd25519PublicKey(owner)) {
    try {
      await server().getAccount(owner);
    } catch {
      throw new BadRequest("this account does not exist on testnet yet: get test XLM first");
    }
    return;
  }
  await assertSmartAccount(owner);
}

export async function assertSmartAccount(owner: string) {
  if (!StrKey.isValidContract(owner)) throw new BadRequest("owner must be a Stellar account (G…) or a passkey smart account (C…)");
  if ((await codeHash(owner)) !== SMART_ACCOUNT_WASM_HASH) throw new BadRequest("owner is not a deployed smart account");
}

/**
 * Deploys a Rentstar vault (same WASM as the demo vault) owned by `owner` (passkey smart account or
 * Freighter G-account) and
 * initialises it with the demo policy. One vault per owner; returns the existing one if any.
 * init has no auth (02 §4), so deploy + init run back to back in this process.
 */
export async function vaultFor(owner: string): Promise<{ vault: string; created: boolean; hashes: string[] }> {
  const existing = registry()[owner];
  if (existing) return { vault: existing.vault, created: false, hashes: [] };
  await assertSandboxOwner(owner);
  const d = deployments();
  const relayer = keypair("relayer").publicKey();
  // The deployment is in the salt so the same owner gets a fresh address after a redeploy.
  const salt = createHash("sha256").update(`rentstar-passkey-vault:${d.contracts.vault}:${owner}`).digest();
  const deployed = await submitOp(Operation.createCustomContract({ address: new Address(relayer), wasmHash: await mainVaultWasmHash(), salt }));
  if (deployed.status !== "SUCCESS" || typeof deployed.result !== "string") throw new Error(`vault deploy failed (${deployed.hash})`);
  const vault = deployed.result;
  const DAY = 86_400n;
  const cfg = xdr.ScVal.scvMap(
    [
      ["agent", new Address(d.identities.agent!).toScVal()],
      ["buffer", nativeToScVal(0n, { type: "i128" })],
      ["demo_mode", xdr.ScVal.scvBool(true)],
      ["haircut_bps", xdr.ScVal.scvU32(800)],
      ["horizon_secs", nativeToScVal(35n * DAY, { type: "u64" })],
      ["max_deploy_bps", xdr.ScVal.scvU32(9000)],
      ["min_haircut_bps", xdr.ScVal.scvU32(500)],
      ["min_horizon_secs", nativeToScVal(30n * DAY, { type: "u64" })],
      ["owner", new Address(owner).toScVal()],
      ["pay_lead_secs", nativeToScVal(3n * DAY, { type: "u64" })],
      ["price_adapter", new Address(d.contracts.priceAdapter).toScVal()],
      ["usdc", new Address(d.usdc).toScVal()],
      ["yield_enabled", xdr.ScVal.scvBool(true)],
    ].map(([k, v]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k as string), val: v as xdr.ScVal })),
  );
  const inited = await submitOp(Operation.invokeContractFunction({ contract: vault, function: "init", args: [cfg] }));
  if (inited.status !== "SUCCESS") throw new Error(`vault init failed (${inited.hash})`);
  const r = readRegistry();
  r[owner] = { vault, createdAt: new Date().toISOString(), deployment: d.contracts.vault };
  saveRegistry(r);
  return { vault, created: true, hashes: [deployed.hash, inited.hash] };
}

/** DEMO_MODE top-up: the relayer's USDC float -> a sandbox owner, once per account. */
/** Smallest top-up still worth sending: one demo rent payment (1,500 CLP ≈ 1.5 USDC) plus margin. */
export const MIN_TOPUP = 20_000_000n; // 2 USDC

/** Relayer USDC float (the faucet), or null if unreadable. */
export const faucetBalance = (): Promise<bigint | null> => tokenBalance(deployments().usdc, keypair("relayer").publicKey()).catch(() => null);

export async function demoTopUp(owner: string, amount: bigint): Promise<Submitted & { amount: bigint }> {
  const e = registry()[owner];
  if (!e) throw new BadRequest("create the vault first");
  if (e.funded) throw new BadRequest("this account already got its demo USDC");
  const d = deployments();
  const relayer = keypair("relayer").publicKey();
  if (StrKey.isValidEd25519PublicKey(owner) && (await tokenBalance(d.usdc, owner)) === null) {
    throw new BadRequest("add the USDC trustline to your account first");
  }
  const have = await tokenBalance(d.usdc, relayer);
  // Low float: hand out what is left if it still covers the demo rent (MIN_TOPUP), else say so.
  const give = have === null || have >= amount ? amount : have >= MIN_TOPUP ? have : 0n;
  if (give === 0n) {
    throw new BadRequest(
      StrKey.isValidEd25519PublicKey(owner)
        ? "The test-USDC faucet is empty right now. Get 20 test USDC from faucet.circle.com (Stellar testnet) and continue."
        : "The test-USDC faucet is empty right now. It is refilled from the rent visitors pay; try again later, or sign in with Freighter and use faucet.circle.com.",
    );
  }
  amount = give;
  const res = await submitOp(
    Operation.invokeContractFunction({
      contract: d.usdc,
      function: "transfer",
      args: [new Address(relayer).toScVal(), new Address(owner).toScVal(), nativeToScVal(amount, { type: "i128" })],
    }),
  );
  if (res.status === "SUCCESS") {
    const all = readRegistry();
    all[owner] = { ...e, funded: res.hash };
    saveRegistry(all);
  }
  return { ...res, amount };
}


/**
 * Test XLM for a new Freighter account: Friendbot, testnet only (developers.stellar.org, networks:
 * "Friendbot API … https://friendbot.stellar.org"; create-account guide: `${friendbot_url}?addr=${account_id}`, GET).
 * Called server-side so the browser does not depend on Friendbot's CORS headers. No key involved.
 */
export async function friendbot(account: string): Promise<{ ok: true; created: boolean }> {
  if (!StrKey.isValidEd25519PublicKey(account)) throw new BadRequest("account must be a G… address");
  try {
    await server().getAccount(account);
    return { ok: true, created: false }; // already exists: fees are paid from its XLM
  } catch {
    /* not found: fund it */
  }
  const r = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(account)}`, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new BadRequest(`Friendbot refused (HTTP ${r.status}); try again in a minute`);
  return { ok: true, created: true };
}
