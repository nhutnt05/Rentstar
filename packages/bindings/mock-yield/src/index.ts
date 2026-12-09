export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAFDNQJN3Q46OGM7OAUCANZ3O2U4PVVH3YLFPSHTKQ4C2I43ICFE6Z7G",
  },
} as const;