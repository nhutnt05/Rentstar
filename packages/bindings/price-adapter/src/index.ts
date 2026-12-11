export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CDCT5FYKL6WONIM6WSJ6DW6XKAQPYVVSZHWZ2RKODTKLNRCKZ2GACGQ2",
  },
} as const;