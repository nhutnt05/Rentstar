// Env, network config and identity keys for the demo scripts.
// Secrets come from `<NAME>_SECRET` in .env, else from the Stellar CLI identity
// of the same name (`stellar keys secret <name>`). Never printed.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { Keypair, Networks } from "@stellar/stellar-sdk";

export function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`missing env ${name} (see .env.example)`);
  return v;
}

export const TESTNET = {
  rpcUrl: process.env.TESTNET_RPC_URL?.trim() || "https://soroban-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
};

export const MAINNET = {
  rpcUrl: process.env.MAINNET_RPC_URL?.trim() || "https://mainnet.sorobanrpc.com",
  networkPassphrase: Networks.PUBLIC,
};

const WIN_CLI = "C:/Program Files (x86)/Stellar CLI/stellar.exe";

/** Stellar CLI binary: STELLAR_BIN, else the winget install path on Windows, else `stellar` on PATH. */
export function stellarBin(): string {
  if (process.env.STELLAR_BIN) return process.env.STELLAR_BIN;
  if (process.platform === "win32" && existsSync(WIN_CLI)) return WIN_CLI;
  return "stellar";
}

/** Runs the Stellar CLI and returns trimmed stdout. Logs (stderr) are passed through. */
export function stellar(args: string[]): string {
  return execFileSync(/*turbopackIgnore: true*/ stellarBin(), args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 16 * 1024 * 1024,
  }).trim();
}

export type Role = "admin" | "relayer" | "keeper" | "agent" | "tenant" | "landlord";
export const ROLES: Role[] = ["admin", "relayer", "keeper", "agent", "tenant", "landlord"];

// On globalThis: Next dev gives each route (and each hot reload) its own copy of this module, so a
// module-level Map would call the CLI again and again. One CLI call per role per process.
const g = globalThis as typeof globalThis & { __rentstarKeys?: Map<Role, Keypair> };
const cache = (g.__rentstarKeys ??= new Map<Role, Keypair>());

/**
 * `stellar keys secret <role>`, retried twice. Seen on Windows during the Day 10 / P3 run: the CLI
 * exited once with 0xC0000142 (process failed to initialise) and the request got a 500. Hosted
 * deployments set *_SECRET in .env and never reach this path.
 */
function secretFromCli(role: Role): string {
  for (let attempt = 1; ; attempt++) {
    try {
      return stellar(["keys", "secret", role]);
    } catch (e) {
      if (attempt >= 3) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300 * attempt); // sync pause, keypair() is sync
    }
  }
}

export function keypair(role: Role): Keypair {
  // Set by apps/web/next.config.ts: the web server may only sign as these roles.
  const allowed = process.env.RENTSTAR_ALLOWED_ROLES?.split(",");
  if (allowed && !allowed.includes(role)) throw new Error(`role "${role}" is not allowed in this process`);
  const hit = cache.get(role);
  if (hit) return hit;
  const fromEnv = process.env[`${role.toUpperCase()}_SECRET`]?.trim();
  const secret = fromEnv || secretFromCli(role);
  const kp = Keypair.fromSecret(secret);
  cache.set(role, kp);
  return kp;
}

export const address = (role: Role): string => keypair(role).publicKey();
