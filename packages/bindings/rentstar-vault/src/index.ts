export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CB7YUBDJ55ONBZTDZBCFTUFN4VNNEKCYSHC2H4WZ4MRCS3RHUHLLJZTW",
  },
} as const;