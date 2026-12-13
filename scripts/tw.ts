// Trustless Work (TW) REST client + testnet trial (docs/09 §3, docs/03 §6, docs/07 checks #5/#6).
//
// Endpoints come from the live OpenAPI of the dev API (https://dev.api.trustlesswork.com/docs-json)
// and docs.trustlesswork.com; see docs/07 #5 for the quoted pages. Flow per the docs: every write
// endpoint returns `unsignedTransaction` (XDR); the signer signs it (wallet in the web app, a local
// key in the trial) and it is POSTed to `/helper/send-transaction` as `signedXdr`.
//
// The builders below take addresses and return unsigned XDR, so the web server (apps/web/src/app/api/tw)
// uses them without any key; TW_API_KEY stays server-side. Only the trial signs with local keys.
//
// Usage (scripts only):
//   pnpm --filter @rentstar/scripts tw trial    # deploy + fund + milestone 1 + check #6
import { writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { address, env, keypair, type Role } from "./lib/env";
import { send, view, fmtUsdc, USDC_UNIT } from "./lib/chain";

export const TW_TESTNET_URL = "https://dev.api.trustlesswork.com";
// Circle testnet USDC (docs/07 #4). TW blocks use the issuer G-address as trustline.address.
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const base = () => (process.env.TW_API_URL?.trim() || TW_TESTNET_URL).replace(/\/$/, "");

export type Raw = { path: string; status: number; body: unknown };
/** Raw request log, filled only by the trial (the web server must not grow a global array). */
export const trace: Raw[] = [];
let tracing = false;

export class TwError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function twCall(method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<unknown> {
  const res = await fetch(`${base()}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-api-key": env("TW_API_KEY") },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* keep raw text */
  }
  if (tracing) trace.push({ path: `${method} ${path}`, status: res.status, body: parsed });
  if (!res.ok) {
    const msg = (parsed as { message?: unknown })?.message;
    throw new TwError(`Trustless Work ${path} -> ${res.status}: ${typeof msg === "string" ? msg : text.slice(0, 300)}`, res.status);
  }
  return parsed;
}

/**
 * Stroops -> the decimal number TW expects ("amount": number, 1 = 1 USDC). Exact: the decimal string
 * with ≤ 7 decimals round-trips through a JS number, and TW stores it on-chain as i128 stroops again
 * (verified 2026-12-13: 1.2345678 -> 12345678, docs/07 #5). Not for arithmetic.
 */
export function stroopsToTw(v: bigint): number {
  if (v <= 0n) throw new Error("amount must be > 0");
  if (v > 9_000_000_000n * USDC_UNIT) throw new Error("amount too large for a TW number");
  return Number(fmtUsdc(v));
}

async function unsigned(path: string, body: unknown): Promise<string> {
  const r = (await twCall("POST", path, body)) as { unsignedTransaction?: string };
  if (!r.unsignedTransaction) throw new TwError(`Trustless Work ${path}: no unsignedTransaction in response`, 502);
  return r.unsignedTransaction;
}

/** POST /helper/send-transaction. On deploy the response carries `contractId` and `escrow`. */
export const submitSigned = (signedXdr: string) =>
  twCall("POST", "/helper/send-transaction", { signedXdr }) as Promise<{ status?: string; message?: string; contractId?: string }>;

export interface EscrowSpec {
  engagementId: string;
  title: string;
  description: string;
  /** Milestone amounts in stroops; milestone i = amounts[i]. */
  milestones: { description: string; amount: bigint }[];
  receiver: string;
  approver: string;
  serviceProvider: string;
  releaseSigner: string;
  platformAddress: string;
  disputeResolver: string;
  /** Account that signs and pays for the deploy. */
  signer: string;
}

/** Body of POST /deployer/multi-release (pure, tested). platformFee 0: Rentstar takes no fee. */
export function deployBody(o: EscrowSpec) {
  return {
    signer: o.signer,
    engagementId: o.engagementId,
    title: o.title,
    description: o.description,
    roles: {
      approver: o.approver,
      serviceProvider: o.serviceProvider,
      platformAddress: o.platformAddress,
      releaseSigner: o.releaseSigner,
      disputeResolver: o.disputeResolver,
    },
    platformFee: 0,
    milestones: o.milestones.map((m) => ({ description: m.description, amount: stroopsToTw(m.amount), receiver: o.receiver })),
    trustline: { address: USDC_ISSUER, symbol: "USDC" },
  };
}

export const buildDeploy = (o: EscrowSpec) => unsigned("/deployer/multi-release", deployBody(o));
export const buildFund = (contractId: string, amount: bigint, signer: string) =>
  unsigned("/escrow/multi-release/fund-escrow", { contractId, signer, amount: stroopsToTw(amount) });
export const buildComplete = (contractId: string, i: number, evidence: string, serviceProvider: string) =>
  unsigned("/escrow/multi-release/change-milestone-status", {
    contractId, milestoneIndex: String(i), newEvidence: evidence, newStatus: "Completed", serviceProvider,
  });
export const buildApprove = (contractId: string, i: number, approver: string) =>
  unsigned("/escrow/multi-release/approve-milestone", { contractId, milestoneIndex: String(i), approver });
export const buildRelease = (contractId: string, i: number, releaseSigner: string) =>
  unsigned("/escrow/multi-release/release-milestone-funds", { contractId, releaseSigner, milestoneIndex: String(i) });

export interface ChainMilestone {
  description: string;
  amount: bigint;
  receiver: string;
  status: string;
  flags: { approved: boolean; disputed: boolean; released: boolean; resolved: boolean };
}
export interface ChainEscrow {
  engagement_id: string;
  title: string;
  milestones: ChainMilestone[];
  roles: { approver: string; release_signer: string; service_provider: string; dispute_resolver: string; platform: string };
  trustline: { address: string };
}

/**
 * Escrow read from the contract itself (`get_escrow`), not the TW indexer. Throws if not a TW escrow.
 * `get_escrow` returns Result<Escrow, Error>: the SDK gives an Ok/Err object, unwrap() throws on Err.
 */
export async function readEscrow(contractId: string): Promise<ChainEscrow> {
  const r = await view<{ unwrap: () => ChainEscrow }>(contractId, "get_escrow");
  return r.unwrap();
}

// --- trial helpers: sign with a local key ------------------------------------------------------

async function signAndSubmit(xdr: Promise<string>, role: Role): Promise<Record<string, unknown>> {
  const tx = TransactionBuilder.fromXDR(await xdr, Networks.TESTNET);
  tx.sign(keypair(role));
  return (await submitSigned(tx.toXDR())) as Record<string, unknown>;
}

export type Milestone = { description: string; amount: number; receiver: string };

/** Trial deploy: `amount`s in TW decimal units (USDC). */
export async function deployEscrow(o: {
  engagementId: string;
  title: string;
  description: string;
  milestones: Milestone[];
  approver: string;
  serviceProvider: string;
  releaseSigner: string;
  platformAddress: string;
  disputeResolver: string;
  signer: Role;
}): Promise<{ contractId: string; raw: Record<string, unknown> }> {
  const body = {
    ...deployBody({ ...o, milestones: [], receiver: "", signer: address(o.signer) }),
    milestones: o.milestones,
  };
  const raw = await signAndSubmit(unsigned("/deployer/multi-release", body), o.signer);
  const contractId = String(raw.contractId ?? "");
  if (!contractId.startsWith("C")) throw new Error(`deploy: no contractId in ${JSON.stringify(raw)}`);
  return { contractId, raw };
}

export const fundEscrow = (contractId: string, amount: number, signer: Role) =>
  signAndSubmit(unsigned("/escrow/multi-release/fund-escrow", { contractId, signer: address(signer), amount }), signer);
export const completeMilestone = (contractId: string, i: number, evidence: string, provider: Role) =>
  signAndSubmit(buildComplete(contractId, i, evidence, address(provider)), provider);
export const approveMilestone = (contractId: string, i: number, approver: Role) =>
  signAndSubmit(buildApprove(contractId, i, address(approver)), approver);
export const releaseMilestone = (contractId: string, i: number, releaseSigner: Role) =>
  signAndSubmit(buildRelease(contractId, i, address(releaseSigner)), releaseSigner);

export const getEscrow = (contractId: string) =>
  twCall("GET", `/helper/get-escrow-by-contract-ids?contractIds[]=${contractId}&validateOnChain=true`);

/** On-chain USDC balance (stroops) via the SAC, independent of the TW indexer. */
const usdcBalance = (id: string) => view<bigint>(env("USDC_TESTNET"), "balance", { id });

// ---------------------------------------------------------------------------------------------
// Trial: milestone 0 = security deposit, 1..6 = months; receiver = landlord, approver = tenant.

function leaseMilestones(landlord: string, amount: number): Milestone[] {
  return [
    { description: "Security deposit", amount, receiver: landlord },
    ...[1, 2, 3, 4, 5, 6].map((m) => ({ description: `Rent month ${m}`, amount, receiver: landlord })),
  ];
}

async function step<T>(name: string, f: () => Promise<T>): Promise<T | { error: string }> {
  try {
    const r = await f();
    console.log(`✔ ${name}`);
    return r;
  } catch (e) {
    console.log(`✘ ${name}: ${(e as Error).message}`);
    return { error: (e as Error).message };
  }
}

async function trial() {
  const landlord = address("landlord");
  const tenant = address("tenant");
  const admin = address("admin");
  const AMOUNT = 1; // 1 USDC per milestone keeps the trial inside the faucet budget
  const out: Record<string, unknown> = { at: new Date().toISOString(), api: base() };
  const roles = {
    approver: tenant,
    serviceProvider: landlord,
    releaseSigner: tenant,
    platformAddress: admin,
    disputeResolver: admin,
    signer: "admin" as Role,
  };
  const bal = async () => ({ landlord: fmtUsdc(await usdcBalance(landlord)), admin: fmtUsdc(await usdcBalance(admin)) });

  // A: funded through the TW endpoint (admin funds: tenant holds no USDC on testnet).
  out.before = await bal();
  const a = await deployEscrow({
    engagementId: `rentstar-trial-a-${Date.now()}`,
    title: "Rentstar lease (trial A)",
    description: "Milestone 0 = security deposit, 1..6 = rent months",
    milestones: leaseMilestones(landlord, AMOUNT),
    ...roles,
  });
  out.escrowA = a.contractId;
  console.log("escrow A", a.contractId);
  out.fundA = await step("A fund-escrow 2", () => fundEscrow(a.contractId, 2 * AMOUNT, "admin"));
  out.escrowABalanceAfterFund = fmtUsdc(await usdcBalance(a.contractId));
  out.statusA1 = await step("A milestone 1 Completed", () => completeMilestone(a.contractId, 1, "rent month 1 due", "landlord"));
  out.approveA1 = await step("A approve 1", () => approveMilestone(a.contractId, 1, "tenant"));
  const l0 = await usdcBalance(landlord);
  out.releaseA1 = await step("A release 1", () => releaseMilestone(a.contractId, 1, "tenant"));
  out.landlordDeltaA1 = fmtUsdc((await usdcBalance(landlord)) - l0);
  out.escrowABalanceAfterRelease = fmtUsdc(await usdcBalance(a.contractId));
  out.getEscrowA = await step("A get-escrow", () => getEscrow(a.contractId));

  // B (check #6): plain SAC transfer, no TW fund call, then release milestone 0.
  const b = await deployEscrow({
    engagementId: `rentstar-trial-b-${Date.now()}`,
    title: "Rentstar lease (trial B, direct transfer)",
    description: "Check #6: funded by a plain USDC transfer",
    milestones: leaseMilestones(landlord, AMOUNT),
    ...roles,
  });
  out.escrowB = b.contractId;
  console.log("escrow B", b.contractId);
  out.transferB = await step("B plain USDC transfer 2", () =>
    send(env("USDC_TESTNET"), "transfer", { from: admin, to: b.contractId, amount: 2n * USDC_UNIT }, "admin").then((r) => ({ hash: r.hash })),
  );
  out.escrowBBalanceAfterTransfer = fmtUsdc(await usdcBalance(b.contractId));
  out.getEscrowBBeforeRelease = await step("B get-escrow (before)", () => getEscrow(b.contractId));
  out.statusB0 = await step("B milestone 0 Completed", () => completeMilestone(b.contractId, 0, "deposit release", "landlord"));
  out.approveB0 = await step("B approve 0", () => approveMilestone(b.contractId, 0, "tenant"));
  const l1 = await usdcBalance(landlord);
  out.releaseB0 = await step("B release 0", () => releaseMilestone(b.contractId, 0, "tenant"));
  out.landlordDeltaB0 = fmtUsdc((await usdcBalance(landlord)) - l1);
  out.escrowBBalanceAfterRelease = fmtUsdc(await usdcBalance(b.contractId));
  out.after = await bal();

  out.trace = trace;
  mkdirSync("../logs", { recursive: true });
  writeFileSync("../logs/tw-trial.json", JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  const { trace: _t, getEscrowA: _g, getEscrowBBeforeRelease: _h, ...summary } = out;
  console.log(JSON.stringify(summary, null, 2));
  console.log("raw log: logs/tw-trial.json");
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
const cmd = isMain ? process.argv[2] : undefined;
if (cmd === "trial") {
  tracing = true;
  trial().catch((e) => {
    console.error(e);
    mkdirSync("../logs", { recursive: true });
    writeFileSync("../logs/tw-trial.json", JSON.stringify({ error: String(e), trace }, null, 2));
    process.exit(1);
  });
} else if (cmd) {
  console.error("usage: tw.ts trial");
  process.exit(2);
}
