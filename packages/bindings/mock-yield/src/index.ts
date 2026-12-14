export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CCW5TSPNGHDRAQMTZ4V7I4O4LU53OV4YKLLH6AIY3HWQPQ36TBDLNQ6Z",
  },
} as const;