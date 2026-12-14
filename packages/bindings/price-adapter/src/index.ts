export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBESB5NANXJ3U3WKACHFSRNXPT7TDPTXHLPKXWRFCO73EC5ZZXEIRYZZ",
  },
} as const;