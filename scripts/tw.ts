// Trustless Work (TW) REST client + testnet trial (docs/09 §Trustless Work, docs/07 checks #5/#6).
//
// Endpoints come from the live OpenAPI of the dev API (https://dev.api.trustlesswork.com/docs-json)
// and docs.trustlesswork.com; see docs/07 #5 for the quoted pages. Flow per the docs: every write
// endpoint returns `unsignedTransaction` (XDR); we sign it locally and POST it to
// `/helper/send-transaction` as `signedXdr`. Secrets never leave this process.
//
// Usage (scripts only, never the web server):
//   pnpm --filter @rentstar/scripts tw trial    # deploy + fund + milestone 1 + check #6
import { writeFileSync, mkdirSync } from "node:fs";
import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { address, env, keypair, type Role } from "./lib/env";
import { send, view, fmtUsdc, USDC_UNIT } from "./lib/chain";

export const TW_TESTNET_URL = "https://dev.api.trustlesswork.com";
// Circle testnet USDC (docs/07 #4). TW blocks use the issuer G-address as trustline.address.
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const base = () => (process.env.TW_API_URL?.trim() || TW_TESTNET_URL).replace(/\/$/, "");

export type Raw = { path: string; status: number; body: unknown };
export const trace: Raw[] = [];

async function call(method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<unknown> {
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
  trace.push({ path: `${method} ${path}`, status: res.status, body: parsed });
  if (!res.ok) throw new Error(`TW ${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
  return parsed;
}

/** POST a TW write endpoint, sign the returned XDR as `role`, submit via /helper/send-transaction. */
async function signAndSubmit(path: string, body: unknown, role: Role): Promise<Record<string, unknown>> {
  const r = (await call("POST", path, body)) as { unsignedTransaction?: string };
  if (!r.unsignedTransaction) throw new Error(`TW ${path}: no unsignedTransaction in response`);
  const tx = TransactionBuilder.fromXDR(r.unsignedTransaction, Networks.TESTNET);
  tx.sign(keypair(role));
  return (await call("POST", "/helper/send-transaction", { signedXdr: tx.toXDR() })) as Record<string, unknown>;
}

export type Milestone = { description: string; amount: number; receiver: string };

/** POST /deployer/multi-release. `amount`s are TW decimal units (USDC), not stroops. */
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
  const raw = await signAndSubmit(
    "/deployer/multi-release",
    {
      signer: address(o.signer),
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
      milestones: o.milestones,
      trustline: { address: USDC_ISSUER, symbol: "USDC" },
    },
    o.signer,
  );
  const contractId = String(raw.contractId ?? "");
  if (!contractId.startsWith("C")) throw new Error(`deploy: no contractId in ${JSON.stringify(raw)}`);
  return { contractId, raw };
}

export const fundEscrow = (contractId: string, amount: number, signer: Role) =>
  signAndSubmit("/escrow/multi-release/fund-escrow", { contractId, signer: address(signer), amount }, signer);

export const completeMilestone = (contractId: string, i: number, evidence: string, provider: Role) =>
  signAndSubmit(
    "/escrow/multi-release/change-milestone-status",
    { contractId, milestoneIndex: String(i), newEvidence: evidence, newStatus: "Completed", serviceProvider: address(provider) },
    provider,
  );

export const approveMilestone = (contractId: string, i: number, approver: Role) =>
  signAndSubmit("/escrow/multi-release/approve-milestone", { contractId, milestoneIndex: String(i), approver: address(approver) }, approver);

export const releaseMilestone = (contractId: string, i: number, releaseSigner: Role) =>
  signAndSubmit(
    "/escrow/multi-release/release-milestone-funds",
    { contractId, releaseSigner: address(releaseSigner), milestoneIndex: String(i) },
    releaseSigner,
  );

export const getEscrow = (contractId: string) =>
  call("GET", `/helper/get-escrow-by-contract-ids?contractIds[]=${contractId}&validateOnChain=true`);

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

const cmd = process.argv[2];
if (cmd === "trial") {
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
