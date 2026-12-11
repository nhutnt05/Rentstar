// Generate typed TS clients for the deployed contracts into packages/bindings/<name>.
// Uses the SDK's own generator (`stellar-js generate`, @stellar/stellar-sdk README "CLI"):
// `stellar contract bindings typescript` is deprecated in stellar-cli 30 and points here.
// From --contract-id, so each package also exports `networks.testnet.contractId`.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, readDeployments } from "./lib/deployments.js";

const GENERATOR = resolve(ROOT, "scripts/node_modules/@stellar/stellar-sdk/bin/stellar-js");

const d = readDeployments();
if (!d) {
  console.error("no deployments/testnet.json — run pnpm deploy:testnet first");
  process.exit(1);
}

const targets: [string, string][] = [
  ["mock-oracle", d.contracts.mockOracle],
  ["price-adapter", d.contracts.priceAdapter],
  ["rentstar-vault", d.contracts.vault],
  ["mock-yield", d.contracts.mockYield],
];

for (const [name, id] of targets) {
  const out = resolve(ROOT, "packages/bindings", name);
  execFileSync(
    process.execPath,
    [GENERATOR, "generate", "--contract-id", id, "--network", "testnet", "--output-dir", out, "--contract-name", name, "--overwrite"],
    { stdio: "inherit" },
  );
  console.log(`bindings ${name} (${id}) -> ${out}`);
}

// Build each package (dist/) so workspace packages can import them (engine parity test, web).
// A freshly generated package needs its own deps first: one workspace install covers all.
const tsc = (dir: string) => resolve(dir, "node_modules/typescript/bin/tsc");
const dirs = targets.map(([name]) => resolve(ROOT, "packages/bindings", name));
if (dirs.some((dir) => !existsSync(tsc(dir)))) {
  execFileSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["install"], { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
}
for (const dir of dirs) {
  execFileSync(process.execPath, [tsc(dir), "-p", dir], { stdio: "inherit" });
  console.log(`built ${dir}/dist`);
}
