export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CDPAPUNYRDX5W3PUFJWYKDL52CJWOUSRQSODUG5J7EY3NFTFCUZXYUSE",
  },
} as const;