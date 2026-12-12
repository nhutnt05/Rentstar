"use client";
// Wallet state via Stellar Wallets Kit 2.8 (JSR @creit-tech/stellar-wallets-kit). TESTNET only.
// API checked against the installed typings (_dist/sdk/kit.d.ts): static init / authModal /
// getAddress / getNetwork / disconnect / on(STATE_UPDATED). Freighter is the kit's Varial module.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

type Kit = typeof import("@creit-tech/stellar-wallets-kit/sdk").StellarWalletsKit;

interface WalletState {
  ready: boolean;
  address: string | null;
  /** Network the wallet reports; null until known. */
  networkPassphrase: string | null;
  wrongNetwork: boolean;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  kit: Kit | null;
}

const Ctx = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [kit, setKit] = useState<Kit | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [networkPassphrase, setNetworkPassphrase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshNetwork = useCallback(async (k: Kit) => {
    try {
      const { networkPassphrase: p } = await k.getNetwork();
      setNetworkPassphrase(p);
    } catch {
      /* wallet not connected / locked */
    }
  }, []);

  // Browser only: the kit touches window/localStorage (docs: do not start it during SSR).
  useEffect(() => {
    let off: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const [{ StellarWalletsKit }, { VarialModule }, { Networks, KitEventType }] = await Promise.all([
        import("@creit-tech/stellar-wallets-kit/sdk"),
        import("@creit-tech/stellar-wallets-kit/modules/varial"),
        import("@creit-tech/stellar-wallets-kit/types"),
      ]);
      if (cancelled) return;
      StellarWalletsKit.init({ modules: [new VarialModule()], network: Networks.TESTNET });
      off = StellarWalletsKit.on(KitEventType.STATE_UPDATED, (e) => setAddress(e.payload.address ?? null));
      setKit(() => StellarWalletsKit); // a class is a function: wrap it, or React calls it as an updater
      try {
        const { address: a } = await StellarWalletsKit.getAddress(); // restored session, if any
        setAddress(a);
        await refreshNetwork(StellarWalletsKit);
      } catch {
        /* not connected yet */
      }
    })().catch((e) => setError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      off?.();
    };
  }, [refreshNetwork]);

  // The user can switch network inside Freighter at any time: re-check when the tab regains focus.
  useEffect(() => {
    if (!kit || !address) return;
    const onFocus = () => void refreshNetwork(kit);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [kit, address, refreshNetwork]);

  const connect = useCallback(async () => {
    if (!kit) return;
    setError(null);
    try {
      const { address: a } = await kit.authModal();
      setAddress(a);
      await refreshNetwork(kit);
    } catch (e) {
      setError(String((e as { message?: string })?.message ?? e));
    }
  }, [kit, refreshNetwork]);

  const disconnect = useCallback(async () => {
    if (!kit) return;
    await kit.disconnect();
    setAddress(null);
    setNetworkPassphrase(null);
  }, [kit]);

  const value = useMemo<WalletState>(
    () => ({
      ready: kit !== null,
      address,
      networkPassphrase,
      wrongNetwork: address !== null && networkPassphrase !== null && networkPassphrase !== TESTNET_PASSPHRASE,
      error,
      connect,
      disconnect,
      kit,
    }),
    [kit, address, networkPassphrase, error, connect, disconnect],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be used inside <WalletProvider>");
  return v;
}

export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
