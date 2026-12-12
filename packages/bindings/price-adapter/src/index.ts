export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CATWKO2PRQIAK65YXHBRNFFACSAW6C5P6GG6AIYF7IPPDO4O3EAVTLYQ",
  },
} as const;