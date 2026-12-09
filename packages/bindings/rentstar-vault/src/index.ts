export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAUGHXSOADIUKPGGXBJMVO6ECQS2JTLTIVCFC7YY5VH7MUT73BSQE75Y",
  },
} as const;