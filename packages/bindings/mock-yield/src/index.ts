export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAVDBYXAGVABOS6PABMQF63WD67SBSD5C62QK7QVQ2JQHQ6XW6ZJZGML",
  },
} as const;