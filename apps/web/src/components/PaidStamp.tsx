import { txUrl } from "./TxLink";

/** Signature moment (docs/04): a "PAID ✓" stamp on a paid month, linking to the payment transaction. */
export function PaidStamp({ hash, className = "" }: { hash: string; className?: string }) {
  return (
    <a
      href={txUrl(hash)}
      target="_blank"
      rel="noopener noreferrer"
      title={`Payment transaction ${hash}`}
      className={`inline-block -rotate-6 rounded border-2 border-gold-300 px-1.5 text-[11px] leading-4 font-bold tracking-wider text-gold-300 hover:bg-gold-300/10 ${className}`}
    >
      PAID ✓
    </a>
  );
}
