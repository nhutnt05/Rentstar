import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import type { NextConfig } from "next";

// One .env for the whole repo (root). Server-side only: nothing reaches the browser unless it is
// prefixed NEXT_PUBLIC_. The web server must never hold the ADMIN / TENANT / LANDLORD secrets:
// those keys are skipped here, and RENTSTAR_ALLOWED_ROLES makes scripts/lib/env.ts keypair()
// refuse any other role (also its `stellar keys` fallback). Demo routes use relayer + keeper only.
const FORBIDDEN = /^(ADMIN|TENANT|LANDLORD)_SECRET$/;
const rootEnv = resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) {
  for (const [k, v] of Object.entries(parseEnv(readFileSync(rootEnv, "utf8")))) {
    if (!FORBIDDEN.test(k) && process.env[k] === undefined) process.env[k] = v;
  }
}
for (const k of Object.keys(process.env)) if (FORBIDDEN.test(k)) delete process.env[k];
process.env.RENTSTAR_ALLOWED_ROLES = "relayer,keeper,agent";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    // See src/lib/shims/creit-tech-swk.ts (smart-account-kit -> @metamask/connect-stellar import).
    resolveAlias: { "@creit.tech/stellar-wallets-kit": "./src/lib/shims/creit-tech-swk.ts" },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
