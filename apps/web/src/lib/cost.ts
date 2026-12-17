// Cost comparison on receipts and the landing page (display only). One sourced figure, kept here:
// World Bank Remittance Prices Worldwide homepage, read 2026-12-17: "Globally, sending remittances
// costs an average of 6.36 percent of the amount sent." (Q3 2025 report; the global average total
// cost of sending USD 200). Rentstar's side is measured: the network fee each pay() tx was charged.

export const RPW = {
  bps: 636n,
  pct: "6.36%",
  source: "World Bank, Remittance Prices Worldwide (Q3 2025)",
  url: "https://remittanceprices.worldbank.org/",
} as const;

/** What the World Bank global average (6.36%) would cost on `usdc` (7-decimal stroops), rounded half up. */
export function typicalTransferCost(usdc: bigint): bigint {
  return (usdc * RPW.bps + 5_000n) / 10_000n;
}

/** Stroops (1 XLM = 10^7) as XLM text, trailing zeros trimmed: 9566n -> "0.0009566". */
export function formatXlm(stroops: bigint): string {
  const whole = stroops / 10_000_000n;
  const frac = (stroops % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/**
 * A measured example for the landing page: a keeper pay() on a sandbox vault (CLP 1,500, Stellar testnet),
 * fee read 2026-12-17 with RPC getTransaction + inspectChargedFees: charged.total = 9566 stroops.
 * The explorer link keeps it checkable after RPC history expires.
 */
export const MEASURED_PAY = {
  tx: "f6021b59ff65edb7cf185b76c4307364e2aa9e9b2ffc35e0d4a06df9fa610360",
  feeStroops: 9_566n,
} as const;
