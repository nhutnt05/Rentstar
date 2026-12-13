// Türkiye mode (docs/00 §4, 02 §8 "TR mode", 05 close): a second vault on the same price adapter with
// yield_enabled=false and a TRY rent indexed +31.13 % per contract year (the legal rent-increase cap
// for Dec 2026, docs/00). Owner = tenant like the main vault. Writes deployments.trVault.
// Run after deploy + seed (demo:reset does): `pnpm --filter @rentstar/scripts tr:setup`.
import { pathToFileURL } from "node:url";
import { address } from "./lib/env";
import { fmtUsdc, send, view, USDC_UNIT } from "./lib/chain";
import { readDeployments, writeDeployments } from "./lib/deployments";
import { deployWasm } from "./deploy";
import { relayOnce } from "./relayer";

const DAY = 86_400n;
const DEPOSIT = 12n * USDC_UNIT; // covers one 500 TRY payment (≈9.8 USDC) + 8 % haircut inside the 35-day window
export const TR_RENT = { currency: "TRY", amount_local: 50_000n /* 500.00 TRY */, local_decimals: 2, count: 14, indexation_bps: 3113 };

export async function setupTr() {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json: run deploy first");
  const { usdc } = d;
  const admin = address("admin");
  const tenant = address("tenant");
  const bal = await view<bigint>(usdc, "balance", { id: admin });
  if (bal < DEPOSIT) throw new Error(`admin has ${fmtUsdc(bal)} USDC, TR vault needs ${fmtUsdc(DEPOSIT)}`);

  await relayOnce(d.contracts.mockOracle); // fresh TRY price for add_obligation

  const vault = deployWasm("rentstar_vault");
  await send(
    vault,
    "init",
    {
      cfg: {
        owner: tenant,
        agent: address("agent"),
        usdc,
        price_adapter: d.contracts.priceAdapter,
        horizon_secs: 35n * DAY,
        haircut_bps: 800,
        buffer: 0n,
        min_horizon_secs: 30n * DAY,
        min_haircut_bps: 500,
        max_deploy_bps: 9000,
        pay_lead_secs: 3n * DAY,
        yield_enabled: false, // TR mode: interest-like returns restricted
        demo_mode: true,
      },
    },
    "admin",
  );
  await send(vault, "set_demo_operator", { operator: address("keeper") }, "tenant");
  await send(usdc, "transfer", { from: admin, to: tenant, amount: DEPOSIT }, "admin");
  await send(vault, "deposit", { amount: DEPOSIT }, "tenant");
  const now = await view<bigint>(vault, "now");
  const { result: id } = await send<number>(
    vault,
    "add_obligation",
    {
      payee: address("landlord"),
      ...TR_RENT,
      first_due: now + 10n * DAY,
      interval_secs: 30n * DAY,
      memo: "Kira Istanbul - Elif (demo, +31.13%/yr)",
    },
    "tenant",
  );
  writeDeployments({ ...d, trVault: { vault, obligationId: id, createdAt: new Date().toISOString() } });
  const required = await view<bigint>(vault, "required_reserve");
  console.log(`TR vault ${vault}: obligation #${id} 500.00 TRY × 14, +31.13 %/yr, liquid ${fmtUsdc(DEPOSIT)}, required ${fmtUsdc(required)}`);
  return vault;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  setupTr().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
