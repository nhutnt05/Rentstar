// bigint money -> display strings (docs/04: the UI never computes money with floats).
// Integers become exact decimal strings; Intl.NumberFormat formats decimal strings exactly
// (no Number conversion), so 20-digit values keep every digit.

export const USDC_DECIMALS = 7;
export type Rounding = "halfExpand" | "ceil" | "floor" | "trunc";

/** Exact decimal string of `value / 10^decimals`, e.g. (437463744n, 7) -> "43.7463744". */
export function toDecimalString(value: bigint, decimals: number): string {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  if (decimals === 0) return `${neg ? "-" : ""}${abs}`;
  const s = abs.toString().padStart(decimals + 1, "0");
  const int = s.slice(0, -decimals);
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return `${neg ? "-" : ""}${int}${frac ? `.${frac}` : ""}`;
}

const asBig = (v: bigint | string): bigint => (typeof v === "bigint" ? v : BigInt(v));

// Intl.NumberFormat accepts decimal strings at runtime (ECMA-402 NumberFormat v3); the DOM lib types say number|bigint.
const fmt = (nf: Intl.NumberFormat, dec: string): string => nf.format(dec as unknown as number);

export interface UsdcOptions {
  /** Fraction digits shown (default 2; 7 = exact stroops). */
  digits?: number;
  /** Default halfExpand. Use "ceil" for amounts the user must send (top-ups), so they are never short. */
  rounding?: Rounding;
  /** Append " USDC" (default true). */
  unit?: boolean;
  locale?: string;
}

/** Stroops -> "1,234.57 USDC". */
export function formatUsdc(stroops: bigint | string, o: UsdcOptions = {}): string {
  const digits = o.digits ?? 2;
  const nf = new Intl.NumberFormat(o.locale ?? "en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    roundingMode: o.rounding ?? "halfExpand",
  });
  const s = fmt(nf, toDecimalString(asBig(stroops), USDC_DECIMALS));
  return o.unit === false ? s : `${s} USDC`;
}

export type LocalCurrency = "CLP" | "TRY" | "ARS";

/** Display locale per currency (docs/04: es-CL, tr-TR; ARS -> es-AR). */
export const CURRENCY_LOCALE: Record<LocalCurrency, string> = { CLP: "es-CL", TRY: "tr-TR", ARS: "es-AR" };

/** Minor units with explicit decimals -> "$45.000" (CLP), "₺25.000,50" (TRY). */
export function formatLocal(amount: bigint | string, localDecimals: number, currency: string): string {
  const locale = CURRENCY_LOCALE[currency as LocalCurrency] ?? "en-US";
  const nf = new Intl.NumberFormat(locale, { style: "currency", currency });
  return fmt(nf, toDecimalString(asBig(amount), localDecimals));
}

/**
 * Oracle price (USD per 1 unit, `decimals` dp) -> "1 USD = 1,034.71 CLP".
 * Units per USD = 10^decimals / price, computed in bigint with 2 extra digits.
 */
export function formatFx(price: bigint | string, decimals: number, currency: string, digits = 2): string {
  const p = asBig(price);
  if (p <= 0n) return `— ${currency}`;
  const scaled = (10n ** BigInt(decimals + digits) + p / 2n) / p; // half-up
  const nf = new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `1 USD = ${fmt(nf, toDecimalString(scaled, digits))} ${currency}`;
}
