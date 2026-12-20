// End-to-end Trustless Work evidence on the CURRENT deployment (docs/09 §3, docs/03 §6), without
// touching the shared demo vaults:
//   fresh vault (same WASM as the demo vault, owner = tenant) -> TW multi-release escrow
//   (milestone 0 = security deposit, 1 = rent) -> rent obligation whose payee is the escrow ->
//   demo clock into the pay window -> pay() sends the USDC into the escrow ->
//   landlord marks the rent milestone Completed -> tenant approves and releases -> landlord paid.
// Registers the vault as deployments.twVault so /landlord/[escrow] and /receipt/[tx] can read it.
// Roles as in the TW trial (scripts/tw.ts): approver/release signer = tenant, service provider and
// receiver = landlord, platform/dispute resolver = admin. Writes logs/tw-evidence.json.
//
//   pnpm --filter @rentstar/scripts tw:evidence
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { occurrenceUsdc, type Obligation, type PriceInfo } from "@rentstar/engine";
import { address, stellar } from "./lib/env";
import { fmtUsdc, send, TESTNET_SERVER, USDC_UNIT, view } from "./lib/chain";
import { readDeployments, ROOT, writeDeployments } from "./lib/deployments";
import { relayOnce } from "./relayer";
import { approveMilestone, completeMilestone, deployEscrow, readEscrow, releaseMilestone } from "./tw";

const DAY = 86_400n;
const RENT = { currency: "CLP", amount_local: 1_500n, local_decimals: 0, count: 1, indexation_bps: 0 };
const VAULT_DEPOSIT = 35n * USDC_UNIT / 10n; // 3.5 USDC: one 1,500 CLP payment (≈1.5 USDC) + haircut, with margin
const ESCROW_DEPOSIT = USDC_UNIT; // milestone 0, security deposit (also absorbs an FX tick between deploy and pay)
const FLOAT = 5n * USDC_UNIT; // relayer float -> tenant for the two deposits

const tx = (h: string) => `https://stellar.expert/explorer/testnet/tx/${h}`;
const hashOf = (r: unknown): string => {
  const o = r as { hash?: string; txHash?: string; transactionHash?: string };
  return String(o?.hash ?? o?.txHash ?? o?.transactionHash ?? "");
};

async function main() {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json");
  const { usdc } = d;
  const tenant = address("tenant");
  const landlord = address("landlord");
  const admin = address("admin");
  const out: Record<string, unknown> = { at: new Date().toISOString(), demoVaultCode: d.contracts.vault };
  const log = (k: string, v: unknown) => {
    out[k] = v;
    console.log(`✔ ${k}: ${typeof v === "string" ? v : JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x))}`);
  };

  // 1. Fresh vault from the demo vault's on-chain WASM (same code, not a local build).
  const wasm = await TESTNET_SERVER().getContractWasmByContractId(d.contracts.vault);
  const wasmHash = createHash("sha256").update(wasm).digest("hex");
  const vault = stellar(["contract", "deploy", "--wasm-hash", wasmHash, "--source-account", "admin", "--network", "testnet"]);
  if (!/^C[A-Z2-7]{55}$/.test(vault)) throw new Error(`unexpected deploy output: ${vault}`);
  log("wasmHash", wasmHash);
  log("vault", vault);
  await send(vault, "init", {
    cfg: {
      owner: tenant, agent: address("agent"), usdc, price_adapter: d.contracts.priceAdapter,
      horizon_secs: 35n * DAY, haircut_bps: 800, buffer: 0n, min_horizon_secs: 30n * DAY, min_haircut_bps: 500,
      max_deploy_bps: 9000, pay_lead_secs: 3n * DAY, yield_enabled: false, demo_mode: true,
    },
  }, "admin");
  await send(vault, "set_demo_operator", { operator: address("keeper") }, "tenant");

  // 2. Fund the tenant and the vault.
  log("float", hashOf(await send(usdc, "transfer", { from: address("relayer"), to: tenant, amount: FLOAT }, "relayer")));
  log("deposit", hashOf(await send(vault, "deposit", { amount: VAULT_DEPOSIT }, "tenant")));

  // 3. Escrow milestones at today's oracle price, engine math (ceil), as the web app does (lib/escrow.ts).
  await relayOnce(d.contracts.mockOracle);
  const price = await view<PriceInfo>(d.contracts.priceAdapter, "price", { currency: RENT.currency });
  const now = await view<bigint>(vault, "now");
  const firstDue = now + 4n * DAY;
  const o: Obligation = {
    id: -1, currency: RENT.currency, amountLocal: RENT.amount_local, localDecimals: RENT.local_decimals, firstDue,
    intervalSecs: 30n * DAY, count: 1, paidCount: 0, indexationBps: 0, createdAt: 0n, status: "Active",
  };
  const rentUsdc = occurrenceUsdc(o, firstDue, price);
  log("rentMilestone", `${fmtUsdc(rentUsdc)} USDC for 1,500 CLP`);
  const tw = (v: bigint) => Number(fmtUsdc(v));
  const escrow = await deployEscrow({
    engagementId: `rentstar-${vault.slice(0, 8)}-${Date.now()}`,
    title: "Rentstar lease: Santiago (demo)",
    description: "Payee of a Rentstar rent obligation. Milestone 0 = security deposit, 1 = rent (1,500 CLP).",
    milestones: [
      { description: "Security deposit", amount: tw(ESCROW_DEPOSIT), receiver: landlord },
      { description: "Rent", amount: tw(rentUsdc), receiver: landlord },
    ],
    approver: tenant, serviceProvider: landlord, releaseSigner: tenant, platformAddress: admin, disputeResolver: admin,
    signer: "admin",
  });
  log("escrow", escrow.contractId);
  log("escrowDeposit", hashOf(await send(usdc, "transfer", { from: tenant, to: escrow.contractId, amount: ESCROW_DEPOSIT }, "tenant")));

  // 4. Rent obligation with the escrow as payee, then into the pay window and pay().
  const added = await send<number>(vault, "add_obligation", {
    payee: escrow.contractId, ...RENT, first_due: firstDue, interval_secs: 30n * DAY,
    memo: "Rent Santiago via Trustless Work escrow (demo)",
  }, "tenant");
  log("addObligation", hashOf(added));
  const offset = await view<bigint>(vault, "time_offset");
  await send(vault, "set_time_offset", { caller: address("keeper"), secs: offset + 2n * DAY }, "keeper");
  const balBefore = await view<bigint>(usdc, "balance", { id: escrow.contractId });
  const paid = await send(vault, "pay", { id: added.result }, "keeper");
  const balAfter = await view<bigint>(usdc, "balance", { id: escrow.contractId });
  log("pay", hashOf(paid));
  log("escrowFundedByPay", `${fmtUsdc(balAfter - balBefore)} USDC`);

  // 5. TW milestone flow: landlord completes, tenant approves and releases.
  log("complete", hashOf(await completeMilestone(escrow.contractId, 1, `Rentstar pay() ${hashOf(paid)}`, "landlord")));
  log("approve", hashOf(await approveMilestone(escrow.contractId, 1, "tenant")));
  const l0 = await view<bigint>(usdc, "balance", { id: landlord });
  const released = await releaseMilestone(escrow.contractId, 1, "tenant");
  const l1 = await view<bigint>(usdc, "balance", { id: landlord });
  log("release", hashOf(released));
  log("landlordReceived", `${fmtUsdc(l1 - l0)} USDC`);
  const e = await readEscrow(escrow.contractId);
  log("milestones", e.milestones.map((m) => ({ d: m.description, amount: fmtUsdc(m.amount), status: m.status, ...m.flags })));
  out.raw = { released, paid: { hash: hashOf(paid) } };
  out.links = Object.fromEntries(
    ["float", "deposit", "escrowDeposit", "addObligation", "pay", "complete", "approve", "release"].map((k) => [k, tx(String(out[k]))]),
  );

  // The web app (landlord page, receipts) only reads vaults it knows: register this one.
  writeDeployments({ ...d, twVault: { vault, escrow: escrow.contractId, obligationId: added.result, createdAt: String(out.at) } });
  // TW submits return no tx hash (complete/approve/release): find them on stellar.expert under the escrow.
  out.escrowPage = `https://stellar.expert/explorer/testnet/contract/${escrow.contractId}`;
  mkdirSync(resolve(ROOT, "logs"), { recursive: true });
  writeFileSync(resolve(ROOT, "logs/tw-evidence.json"), JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log("log: logs/tw-evidence.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
