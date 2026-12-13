"use client";
import { shortAddress, useWallet } from "@/lib/wallet";
import { PasskeyConnect, UNAUDITED } from "./PasskeyPanel";

export function WalletButton() {
  const w = useWallet();
  if (!w.address) {
    return (
      <div className="flex items-center gap-2">
      <PasskeyConnect compact />
      <button
        onClick={() => void w.connect()}
        disabled={!w.ready}
        className="rounded-full bg-gold-400 px-4 py-2 text-sm font-semibold text-navy-950 hover:bg-gold-300 disabled:opacity-50"
      >
        {w.ready ? "Connect wallet" : "Loading…"}
      </button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <span className="rounded-full border border-navy-600 bg-navy-800 px-3 py-1.5 font-mono text-sm" title={w.address}>
        {w.passkey && <span className="mr-1 text-xs text-amber-200" title={UNAUDITED}>🔑</span>}
        {shortAddress(w.address)}
      </span>
      <button onClick={() => void w.disconnect()} className="text-sm text-gold-300 hover:text-gold-400">
        Disconnect
      </button>
    </div>
  );
}

/** Banners for wallet problems: wrong network (TESTNET only) and connection errors. */
export function WalletBanner() {
  const w = useWallet();
  if (w.wrongNetwork) {
    return (
      <div role="alert" className="bg-short/15 px-4 py-2 text-center text-sm text-red-200">
        Wrong network: Rentstar runs on <b>Stellar TESTNET</b>. Switch your wallet to Testnet and come back to this tab.
      </div>
    );
  }
  if (w.error) {
    return (
      <div role="alert" className="bg-risk/15 px-4 py-2 text-center text-sm text-amber-200">
        Wallet: {w.error}
      </div>
    );
  }
  return null;
}
