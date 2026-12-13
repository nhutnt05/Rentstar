// Demo seed (docs/06 "Demo seed"): Valentina deposits 180 USDC, 45,000 CLP x 6 monthly
// from now + 10 days, pool seeded with 5 USDC interest, relayer float 5 USDC (one passkey demo
// top-up, apps/web /api/passkey/fund). Never calls the faucet.
import { address, ROLES } from "./lib/env";
import { fmtUsdc, send, USDC_UNIT, view } from "./lib/chain";
import { readDeployments, writeDeployments } from "./lib/deployments";

const DAY = 86_400n;
const DEPOSIT = 180n * USDC_UNIT;
const POOL_SEED = 5n * USDC_UNIT;
const RELAYER_FLOAT = 5n * USDC_UNIT; // = DEMO_TOPUP (apps/web/src/lib/passkeyConfig.ts)
const NEEDED = DEPOSIT + POOL_SEED + RELAYER_FLOAT; // 190 USDC

async function main(): Promise<void> {
  const d = readDeployments();
  if (!d) throw new Error("no deployments/testnet.json — run pnpm deploy:testnet first");
  const { vault, mockYield } = d.contracts;
  const usdc = d.usdc;

  const admin = address("admin");
  const have = await view<bigint>(usdc, "balance", { id: admin });
  if (have < NEEDED) {
    const list = ROLES.map((r) => `  ${r.padEnd(8)} ${address(r)}`).join("\n");
    console.error(
      `admin has ${fmtUsdc(have)} USDC, needs ${fmtUsdc(NEEDED)} — claim the faucet (https://faucet.circle.com, Stellar testnet) for:\n${list}\nthen run pnpm recycle to consolidate.`,
    );
    process.exit(2);
  }

  const tenant = address("tenant");
  await send(usdc, "transfer", { from: admin, to: tenant, amount: DEPOSIT }, "admin");
  await send(vault, "deposit", { amount: DEPOSIT }, "tenant");

  const now = await view<bigint>(vault, "now");
  const firstDue = now + 10n * DAY;
  const { result: id } = await send<number>(
    vault,
    "add_obligation",
    {
      payee: address("landlord"),
      currency: "CLP",
      amount_local: 45_000n,
      local_decimals: 0,
      first_due: firstDue,
      interval_secs: 30n * DAY,
      count: 6,
      indexation_bps: 0,
      memo: "Rent Santiago - Valentina (demo)",
    },
    "tenant",
  );

  // Interest seed: plain USDC transfer to the pool (pays accrued APY; sweep() returns the unused part).
  await send(usdc, "transfer", { from: admin, to: mockYield, amount: POOL_SEED }, "admin");
  // Passkey demo faucet: the relayer sends DEMO_TOPUP to a new passkey account (once per account).
  await send(usdc, "transfer", { from: admin, to: address("relayer"), amount: RELAYER_FLOAT }, "admin");

  const [liquid, required] = await Promise.all([
    view<bigint>(vault, "liquid"),
    view<bigint>(vault, "required_reserve"),
  ]);
  console.log(
    `seeded: obligation #${id}, first due ${new Date(Number(firstDue) * 1000).toISOString()}, liquid ${fmtUsdc(liquid)} USDC, required reserve ${fmtUsdc(required)} USDC`,
  );
  writeDeployments({ ...d, seed: { obligationId: id, firstDue: Number(firstDue), seededAt: new Date().toISOString() } });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
