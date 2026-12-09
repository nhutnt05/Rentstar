// Pure relayer helpers (unit-tested): decimals rescale and the "push if newer" rule.

export interface Quote {
  price: bigint;
  timestamp: bigint;
}

/** Rescales a price from `from` to `to` decimals. Downscaling rounds half-up (display feed, not a payment). */
export function rescale(price: bigint, from: number, to: number): bigint {
  if (from === to) return price;
  if (to > from) return price * 10n ** BigInt(to - from);
  const d = 10n ** BigInt(from - to);
  return (price + d / 2n) / d;
}

/** Push only a positive price strictly newer than what the mock holds. */
export function shouldPush(mainnet: Quote | undefined, mock: Quote | undefined): mainnet is Quote {
  if (!mainnet || mainnet.price <= 0n) return false;
  return !mock || mainnet.timestamp > mock.timestamp;
}
