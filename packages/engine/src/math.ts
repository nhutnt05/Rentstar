// Integer money math, a bit-for-bit port of contracts/shared/src/math.rs (docs/02 §2).
// Every intermediate is checked against the i128 range so the engine fails exactly
// where the contract would revert MathOverflow.

export const USDC_DECIMALS = 7;
export const BPS = 10_000n;
export const MAX_INDEX_YEARS = 5;

const I128_MAX = (1n << 127n) - 1n;
const I128_MIN = -(1n << 127n);

export type EngineErrorCode = "MathOverflow" | "PriceUnavailable";

/** Same names as the contract error enum (shared::Error). */
export class EngineError extends Error {
  constructor(public readonly code: EngineErrorCode) {
    super(code);
    this.name = "EngineError";
  }
}

function i128(x: bigint): bigint {
  if (x > I128_MAX || x < I128_MIN) throw new EngineError("MathOverflow");
  return x;
}

const mul = (a: bigint, b: bigint): bigint => i128(a * b);

/** ceil(a / b); negative `a` or `b <= 0` is MathOverflow, as in the contract. */
export function ceilDiv(a: bigint, b: bigint): bigint {
  if (a < 0n || b <= 0n) throw new EngineError("MathOverflow");
  const q = a / b;
  return a % b === 0n ? q : q + 1n;
}

export function pow10(n: number): bigint {
  return i128(10n ** BigInt(n));
}

/** Local minor units -> USDC stroops, rounded up (in favour of the payee). */
export function toUsdc(amountLocal: bigint, localDec: number, price: bigint, priceDec: number): bigint {
  const num = mul(mul(amountLocal, price), pow10(USDC_DECIMALS));
  const den = mul(pow10(localDec), pow10(priceDec));
  return ceilDiv(num, den);
}

/** x × (1 + bps/10_000), rounded up. */
export function applyBpsUp(x: bigint, bps: number): bigint {
  return ceilDiv(mul(x, BPS + BigInt(bps)), BPS);
}

/** apply_bps_up once per contract year (ceil each step), years capped at 5. */
export function indexAmount(amount: bigint, idxBps: number, years: number): bigint {
  let a = amount;
  for (let i = 0; i < Math.min(years, MAX_INDEX_YEARS); i++) a = applyBpsUp(a, idxBps);
  return a;
}
