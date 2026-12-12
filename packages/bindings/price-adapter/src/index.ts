export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBVRFV3TNSTHXWFY45LKCETY2GCT27PO3JJ23GY23JHKXIESC57K2H6N",
  },
} as const;