export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CCBQHF4SUNMKRZXAR5VLSA347SIGH5GR7MXTXEQCKVR6PGOJQFNVG7YO",
  },
} as const;