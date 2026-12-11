export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAHCXTTNT2NEIM5P4IVEXEBWZPCGHDF3MTNRQ7QYKDBMI5MMT6VQEK7Z",
  },
} as const;