export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAG4TSF7E4BSLTDJUYP3GICY3HBG3ZVVL6MVONQSBHOXAAPAMH4HHMQI",
  },
} as const;