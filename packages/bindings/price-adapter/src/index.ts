export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAJUSGP6ZG7HPX6EWLEDC4GDXQG34DFH6A4WCR4VTFDTDG3JTZOR2ZB5",
  },
} as const;