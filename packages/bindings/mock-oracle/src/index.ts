export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAZ2X3PTCFQWHTMSC6KXIGV5HAOYGTP3ODIYF5CLX3LRYXWJLNJWMBVK",
  },
} as const;