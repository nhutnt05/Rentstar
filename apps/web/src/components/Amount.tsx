import { formatLocal, formatUsdc, type Rounding } from "@/lib/format";

/** USDC amount from stroops (bigint or the API's decimal string). Hover shows the exact 7-digit value. */
export function AmountUsdc({
  value,
  digits = 2,
  rounding,
  className = "",
}: {
  value: bigint | string;
  digits?: number;
  rounding?: Rounding;
  className?: string;
}) {
  return (
    <span className={`tabular-nums ${className}`} title={formatUsdc(value, { digits: 7 })}>
      {formatUsdc(value, { digits, ...(rounding ? { rounding } : {}) })}
    </span>
  );
}

/** Local-currency amount in minor units, formatted in that currency's locale (es-CL, tr-TR, es-AR). */
export function AmountLocal({
  value,
  decimals,
  currency,
  className = "",
}: {
  value: bigint | string;
  decimals: number;
  currency: string;
  className?: string;
}) {
  return <span className={`tabular-nums ${className}`}>{formatLocal(value, decimals, currency)}</span>;
}
