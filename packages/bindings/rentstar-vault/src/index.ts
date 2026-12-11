export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CDPDPNIMFYVGG7R6CUDUZS5THPCVGQRUTF5ORXNH2BLYJZ43HENS5IZY",
  },
} as const;