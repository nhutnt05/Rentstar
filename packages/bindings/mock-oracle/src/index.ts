export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBMGPXFGO5NYVFN2AL22IT337RRX5HLKL3LUIOONPBZ4NYITFC326FZK",
  },
} as const;