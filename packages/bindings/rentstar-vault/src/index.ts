export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBX7AFPVW4LL3CWVBOTDFDHI3DGO22IWCSPSSNHLVBHQXQU6KSCAFGF7",
  },
} as const;