export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CDQPOEFTIAF6P4S7LUSR4R5GKNRHJIKI54NCXG4JWBG4V73ZSDNKACJF",
  },
} as const;