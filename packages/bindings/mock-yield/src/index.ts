export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAEM7C2PEOAFCGH4HXOUXT4VFXW7WX7AU2SWVMU2UZNQD5ACC6WC2HWQ",
  },
} as const;