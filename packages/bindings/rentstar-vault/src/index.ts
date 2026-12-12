export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAF76EGHLBGZ7Y2DQ6HYBVOZDJPFICGERIRZGUGIDAOQQGL36RE6CO5D",
  },
} as const;