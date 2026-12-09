export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAPR4NZSUZ7EYTP5EDW5JBH5CICBPQ64CMKR3HZ2AAFYUD4MONE7ARJN",
  },
} as const;