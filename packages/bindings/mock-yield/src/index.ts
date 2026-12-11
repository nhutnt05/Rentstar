export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CC5XUNPCE3LKC3UNAADANMOAPYX55SVHMQDY74ATL4OOZJKYYYJSDANA",
  },
} as const;