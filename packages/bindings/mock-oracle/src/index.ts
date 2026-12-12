export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBEGJ4JMYH3W7MCM6J32R2RVUVYZTC55OKSADWAAXLXYNLQLF462UFM5",
  },
} as const;