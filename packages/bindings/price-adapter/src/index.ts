export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CABITGQHEJLELN773URXKQLBNDBQ3GHTL2MPRT4QPSEDV6HYBJ2TBNXF",
  },
} as const;