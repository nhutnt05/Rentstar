// Thin wrapper over @stellar/stellar-sdk contract.Client: read calls simulate,
// write calls sign with one identity (plus extra auth-entry signers) and send.
import { contract, rpc } from "@stellar/stellar-sdk";
const { basicNodeSigner } = contract;
import { keypair, MAINNET, TESTNET, type Role } from "./env";

type Args = Record<string, unknown>;

const clients = new Map<string, contract.Client>();

export async function client(contractId: string, role: Role | null, net = TESTNET): Promise<contract.Client> {
  const key = `${contractId}:${role ?? "-"}:${net.networkPassphrase}`;
  const hit = clients.get(key);
  if (hit) return hit;
  const opts: contract.ClientOptions = { contractId, ...net };
  if (role) {
    const kp = keypair(role);
    Object.assign(opts, { publicKey: kp.publicKey(), ...basicNodeSigner(kp, net.networkPassphrase) });
  }
  const c = await contract.Client.from(opts);
  clients.set(key, c);
  return c;
}

/** Simulates a read-only call on testnet and returns the decoded result. */
export async function view<T>(contractId: string, fn: string, args: Args = {}): Promise<T> {
  const tx = await contract.Client.invoke<T>(await client(contractId, null), fn, args);
  return tx.result;
}

/** Simulates a read-only call on mainnet (Reflector). Never signs or sends. */
export async function viewMainnet<T>(contractId: string, fn: string, args: Args = {}): Promise<T> {
  const tx = await contract.Client.invoke<T>(await client(contractId, null, MAINNET), fn, args);
  return tx.result;
}

/**
 * Sends a write call invoked by `role`. `cosigners` sign their auth entries
 * (e.g. the payee for cancel_obligation). Returns the decoded result and tx hash.
 */
export async function send<T>(
  contractId: string,
  fn: string,
  args: Args,
  role: Role,
  cosigners: Role[] = [],
  { force = false }: { force?: boolean } = {},
): Promise<{ result: T; hash: string }> {
  const tx = await contract.Client.invoke<T>(await client(contractId, role), fn, args);
  if (cosigners.length > 0) {
    for (const r of cosigners) {
      const kp = keypair(r);
      await tx.signAuthEntries({
        address: kp.publicKey(),
        signAuthEntry: basicNodeSigner(kp, TESTNET.networkPassphrase).signAuthEntry,
      });
    }
  }
  // force: send even when the simulation has no writes (rebalance's no-op path only extends TTL).
  const sent = await tx.signAndSend({ force });
  const hash = sent.sendTransactionResponse?.hash ?? "";
  return { result: sent.result, hash };
}

// Asset enum of the oracles: Asset::Other(Symbol).
export const other = (sym: string) => ({ tag: "Other", values: [sym] }) as const;

/** RPC server for reads the contract clients do not cover (transactions, events). */
export const TESTNET_SERVER = () => new rpc.Server(TESTNET.rpcUrl);

export const USDC_UNIT = 10_000_000n; // 7 decimals

/** Formats stroops as USDC for logs only (string math, no floats). */
export function fmtUsdc(v: bigint): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const s = `${a / USDC_UNIT}.${(a % USDC_UNIT).toString().padStart(7, "0")}`;
  return neg ? `-${s}` : s;
}
