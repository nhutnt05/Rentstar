export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CCR6J3M5GRXQBO23YG7VB6TRAAJBF3CD2NMLEYCVFDIXI64FO2PQ5ZN3",
  },
} as const;