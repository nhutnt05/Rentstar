export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBDVUUFYSNKCRA4DM7Z73OZQ4ZXRXB7RHKQMRHSK4DP2ANUURJ3QCDMP",
  },
} as const;