const EXPLORER = "https://stellar.expert/explorer/testnet";

export const txUrl = (hash: string): string => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (a: string): string => `${EXPLORER}/${a.startsWith("C") ? "contract" : "account"}/${a}`;

/** Link to a transaction on stellar.expert (testnet). */
export function TxLink({ hash, label, className = "" }: { hash: string; label?: string; className?: string }) {
  return (
    <a
      href={txUrl(hash)}
      target="_blank"
      rel="noopener noreferrer"
      className={`font-mono text-gold-300 underline-offset-2 hover:underline ${className}`}
      title={hash}
    >
      {label ?? `${hash.slice(0, 6)}…${hash.slice(-4)}`} ↗
    </a>
  );
}

/** Link to an account (G…) or contract (C…) on stellar.expert (testnet). */
export function AddressLink({ address, className = "" }: { address: string; className?: string }) {
  const kind = address.startsWith("C") ? "contract" : "account";
  return (
    <a
      href={`${EXPLORER}/${kind}/${address}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`font-mono text-gold-300 underline-offset-2 hover:underline ${className}`}
      title={address}
    >
      {address.slice(0, 4)}…{address.slice(-4)} ↗
    </a>
  );
}
