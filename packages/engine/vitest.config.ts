import { configDefaults, defineConfig } from "vitest/config";

// *.live.test.ts hit testnet: run them with `pnpm --filter @rentstar/engine test:live`.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, "**/*.live.test.ts"] } });
