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

/**
 * Minor units with explicit decimals -> "$45.000" (CLP), "₺25.000,50" (TRY).
 * `code: true` -> "CLP 45.000": use it next to USDC amounts, where a bare "$" reads as US dollars.
 */
export function formatLocal(amount: bigint | string, localDecimals: number, currency: string, o: { code?: boolean } = {}): string {
  const locale = CURRENCY_LOCALE[currency as LocalCurrency] ?? "en-US";
  const nf = new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: o.code ? "code" : "symbol" });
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

// ---------- time (display only: unix seconds are not money) ----------

const asSecs = (v: bigint | string | number): number => Number(v);

/** Unix seconds -> "Dec 22, 2026" (UTC, so every viewer sees the same date as the contract's due). */
export function formatDate(secs: bigint | string | number, o: { year?: boolean; locale?: string } = {}): string {
  return new Intl.DateTimeFormat(o.locale ?? "en-US", {
    month: "short",
    day: "numeric",
    ...(o.year === false ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(asSecs(secs) * 1000);
}

/** Unix seconds -> "Dec 22, 2026, 14:05 UTC". */
export function formatDateTime(secs: bigint | string | number, locale = "en-US"): string {
  const d = new Intl.DateTimeFormat(locale, {
    month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC",
  }).format(asSecs(secs) * 1000);
  return `${d} UTC`;
}

/** Age in seconds -> "45 s ago", "12 min ago", "3 h ago", "2 d ago". */
export function formatAge(secs: number): string {
  if (secs < 0) return "in the future";
  if (secs < 60) return `${Math.floor(secs)} s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86_400) return `${Math.floor(secs / 3600)} h ago`;
  return `${Math.floor(secs / 86_400)} d ago`;
}

/** Relative difference a vs b in basis points, bigint, truncated toward zero; null when b is 0. */
export function diffBps(a: bigint | string, b: bigint | string): bigint | null {
  const x = asBig(a);
  const y = asBig(b);
  if (y === 0n) return null;
  return ((x - y) * 10_000n) / y;
}

/** Basis points -> "+12.27%", "-0.05%", "0.00%". */
export function formatBps(bps: bigint | number): string {
  const b = BigInt(bps);
  const sign = b > 0n ? "+" : b < 0n ? "-" : "";
  const abs = b < 0n ? -b : b;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}%`;
}


// ---------- input ----------

/**
 * User-typed decimal ("1,234.5", "45000") -> integer minor units, exact (no float).
 * Returns null for anything that is not a non-negative number or has more than `decimals` digits after the point.
 */
export function parseDecimal(input: string, decimals: number): bigint | null {
  const s = input.trim().replace(/[,_\s]/g, "");
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || s === "" || s === ".") return null;
  const int = m[1] || "0";
  const frac = m[2] ?? "";
  if (frac.length > decimals) return null;
  return BigInt(int) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}
