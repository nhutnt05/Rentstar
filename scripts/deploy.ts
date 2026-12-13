// Deploy all contracts to testnet in docs/06 order and write deployments/testnet.json.
// Wasm is uploaded/deployed with the Stellar CLI (identity `admin` pays); every
// init/config call goes through @stellar/stellar-sdk.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { address, env, ROLES, stellar } from "./lib/env";
import { other, send, TESTNET_SERVER } from "./lib/chain";
import { ROOT, writeDeployments, type Deployments } from "./lib/deployments";
import { relayOnce } from "./relayer";

const WASM_DIR = resolve(ROOT, "contracts/target/wasm32v1-none/release");
const DAY = 86_400n;

export function deployWasm(name: string): string {
  const id = stellar([
    "contract", "deploy",
    "--wasm", resolve(WASM_DIR, `${name}.wasm`),
    "--source-account", "admin",
    "--network", "testnet",
  ]);
  if (!/^C[A-Z2-7]{55}$/.test(id)) throw new Error(`unexpected deploy output for ${name}: ${id}`);
  console.log(`deployed ${name}: ${id}`);
  return id;
}

export async function deployAll(): Promise<Deployments> {
  const t0 = Date.now();
  const deployedLedger = (await TESTNET_SERVER().getLatestLedger()).sequence; // activity feed scans events from here
  const usdc = env("USDC_TESTNET");
  const reflectorTestnet = env("REFLECTOR_FX_TESTNET");

  // 3. Mock oracle (admin = relayer key), base USD, 14 decimals, resolution 300 s like Reflector.
  const mockOracle = deployWasm("mock_oracle");
  await send(mockOracle, "init", { admin: address("relayer"), base: other("USD"), decimals: 14, resolution: 300 }, "relayer");
  await relayOnce(mockOracle);

  // 4. Price adapter: mock by default, ARS straight from Reflector testnet (07 #2 hybrid plan).
  const priceAdapter = deployWasm("price_adapter");
  await send(priceAdapter, "init", { admin: address("admin"), source: mockOracle, max_age_secs: 5n * DAY }, "admin");
  await send(priceAdapter, "set_currency_source", { currency: "ARS", source: reflectorTestnet }, "admin");

  // 5. Vault, owned by the tenant key (seeded demo vault; see docs/06 USDC recycling).
  const vault = deployWasm("rentstar_vault");
  await send(
    vault,
    "init",
    {
      cfg: {
        owner: address("tenant"),
        agent: address("agent"),
        usdc,
        price_adapter: priceAdapter,
        horizon_secs: 35n * DAY,
        haircut_bps: 800,
        buffer: 0n,
        min_horizon_secs: 30n * DAY,
        min_haircut_bps: 500,
        max_deploy_bps: 9000,
        pay_lead_secs: 3n * DAY,
        yield_enabled: true,
        demo_mode: true,
      },
    },
    "admin",
  );

  // 6. Mock yield pool (own time offset, 02 §6), APY 8%; allow-list it in the vault.
  // Pool admin = relayer, like the mock oracle: one demo key controls both mocks, so the web
  // server's demo routes never need the admin key (Day 7 decision). The 5 USDC interest seed is
  // sent by seed.ts (needs admin USDC).
  const mockYield = deployWasm("mock_yield");
  await send(mockYield, "init", { admin: address("relayer"), usdc, apy_bps: 800 }, "relayer");
  await send(vault, "add_adapter", { adapter: mockYield }, "tenant");
  // Demo operator = keeper: may move the vault's demo clock only (set_time_offset), so the
  // server's /api/demo/time never needs the owner's (tenant) key.
  await send(vault, "set_demo_operator", { operator: address("keeper") }, "tenant");

  // 7. Write IDs.
  const d: Deployments = {
    network: "testnet",
    deployedAt: new Date().toISOString(),
    deployedLedger,
    usdc,
    reflectorTestnet,
    contracts: { mockOracle, priceAdapter, vault, mockYield },
    identities: Object.fromEntries(ROLES.map((r) => [r, address(r)])),
    currencySources: { ARS: reflectorTestnet },
  };
  writeDeployments(d);
  console.log(JSON.stringify(d.contracts, null, 2));
  console.log(`deploy done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return d;
}

async function main(): Promise<void> {
  await deployAll();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
