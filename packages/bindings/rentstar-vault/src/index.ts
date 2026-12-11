export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CDUNI3Y7376JWBODKXP4KAUY5GE6AGGZUDTGZ3IV2XWJSCEEBCQHELYU",
  },
} as const;