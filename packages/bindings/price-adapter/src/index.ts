export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CCQWVKSORZBSPYP2ZO6VYPEXFULJVIOTSIY6BK3VFO6J3DOHVV2APCR3",
  },
} as const;