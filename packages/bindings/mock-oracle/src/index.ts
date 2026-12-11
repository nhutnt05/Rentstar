export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CCMBS5CSXLPJ4QV6AJ7DL2R43UZA6DBWQQKLYRO2B6ATH54GBYZ37NI7",
  },
} as const;