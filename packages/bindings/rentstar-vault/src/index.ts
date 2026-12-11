export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBFMPY3IZCZHKS25VDI32LPKTA4OVM535LKXI4E63W7RTTQKWJ6OQK7L",
  },
} as const;