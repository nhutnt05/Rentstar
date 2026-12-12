import { resolve } from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  // "@/…" -> src/… (same as tsconfig paths). A string alias matches "@" or "@/…" only, not "@stellar/…".
  resolve: { alias: { "@": resolve(process.cwd(), "src") } },
  test: { exclude: [...configDefaults.exclude, ".next/**"] },
});
