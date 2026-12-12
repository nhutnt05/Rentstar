export { Client } from "./client.js";
export * from "./types.js";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CDBTTDEYAOVDNL2RGQLK6HX5WWD3I4YYEYOP3EPQXLDRNFUG6VHLYJMK",
  },
} as const;