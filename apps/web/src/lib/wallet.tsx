"use client";
// Wallet state via Stellar Wallets Kit 2.8 (JSR @creit-tech/stellar-wallets-kit). TESTNET only.
// API checked against the installed typings (_dist/sdk/kit.d.ts): static init / authModal /
// getAddress / getNetwork / disconnect / on(STATE_UPDATED). Freighter is the kit's Varial module.
// Alternative: a passkey smart account (smart-account-kit, lib/passkeyCore.ts; DEMO, UNAUDITED).
// Then `address` is the smart account's C-address and `passkey` is set; fees are paid by our
// server's relayer key (POST /api/passkey/sponsor).
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { contract } from "@stellar/stellar-sdk";
import type { SmartAccountKit } from "smart-account-kit";
import { createAccount, makeKit, sponsorAssembled } from "./passkeyCore";
import { friendlyWalletError } from "./walletErrors";

export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

type Kit = typeof import("@creit-tech/stellar-wallets-kit/sdk").StellarWalletsKit;

/** Public RPC for the browser (same default as lib/tx.ts; server variables never reach the client). */
const RPC = process.env.NEXT_PUBLIC_TESTNET_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";

export interface PasskeySession {
  contractId: string;
  /** Rentstar vault created for this account (POST /api/passkey/vault), or null. */
  vault: string | null;
  /** Hash of the demo USDC top-up, or null. */
  funded: string | null;
  /** Relayer public key: simulation source for vault calls (its fee is paid server-side). */
  relayer: string;
  /** Sign the smart account's auth entries with the passkey and submit through the sponsor route. */
  submit: <T>(tx: contract.AssembledTransaction<T>) => Promise<{ hash: string; result: T }>;
}

/** The signed-in owner's sandbox (docs/10 §7): GET /api/passkey/vault?owner=, for passkey and Freighter. */
export interface SandboxInfo {
  owner: string;
  vault: string | null;
  funded: string | null;
  /** Owner's USDC (stroops, decimal string); null = no trustline yet / unreadable. */
  usdc: string | null;
  /** G-account exists on testnet (always true for a passkey account). */
  exists: boolean;
  keeper: string;
  /** Test USDC the faucet can send now (stroops, decimal string; "0" = empty), null if unknown. */
  faucet: string | null;
}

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
  passkey: PasskeySession | null;
  /** "create": new passkey + smart account; "signin": pick an existing passkey. */
  connectPasskey: (mode: "create" | "signin") => Promise<void>;
  /** Re-reads the passkey account's vault / top-up from the server. */
  refreshPasskey: () => Promise<void>;
  busy: boolean;
  sandbox: SandboxInfo | null;
  /** Re-reads the sandbox (after creating the vault, funding, a trustline…). */
  refreshSandbox: () => Promise<void>;
}

const Ctx = createContext<WalletState | null>(null);

/** One passkey kit per tab, created on first use (browser only). */
let pkKitInstance: SmartAccountKit | null = null;
async function getPkKit(): Promise<SmartAccountKit> {
  if (!pkKitInstance) {
    const { LocalStorageAdapter } = await import("smart-account-kit");
    pkKitInstance = await makeKit(window.location.origin, {
      rpcUrl: RPC,
      networkPassphrase: TESTNET_PASSPHRASE,
      storage: new LocalStorageAdapter(),
    });
  }
  return pkKitInstance;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [kit, setKit] = useState<Kit | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [networkPassphrase, setNetworkPassphrase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pk, setPk] = useState<Omit<PasskeySession, "submit"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [sandbox, setSandbox] = useState<SandboxInfo | null>(null);

  const loadPasskey = useCallback(async (contractId: string) => {
    const r = await fetch(`/api/passkey/vault?owner=${contractId}`);
    const j = (await r.json()) as { vault: string | null; funded: string | null; relayer: string };
    setPk({ contractId, vault: j.vault, funded: j.funded, relayer: j.relayer });
  }, []);

  // Silent restore of a stored passkey session (kit docs: "No options: Silent restore from storage").
  useEffect(() => {
    if (typeof window === "undefined" || !localStorage.getItem("smart-account-kit:session") /* LOCALSTORAGE_SESSION_KEY */) return;
    (async () => {
      const k = await getPkKit();
      const r = await k.connectWallet();
      if (r) await loadPasskey(r.contractId);
    })().catch(() => {
      /* no stored session */
    });
  }, [loadPasskey]);

  const connectPasskey = useCallback(
    async (mode: "create" | "signin") => {
      setError(null);
      setBusy(true);
      try {
        const k = await getPkKit();
        if (mode === "create") {
          const { contractId } = await createAccount(k, `Rentstar tenant ${new Date().toISOString().slice(0, 10)}`);
          await loadPasskey(contractId);
        } else {
          const r = await k.connectWallet({ prompt: true });
          if (r) await loadPasskey(r.contractId);
        }
      } catch (e) {
        setError(friendlyWalletError(e));
      } finally {
        setBusy(false);
      }
    },
    [loadPasskey],
  );

  const refreshPasskey = useCallback(async () => {
    if (pk) await loadPasskey(pk.contractId);
  }, [pk, loadPasskey]);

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
      setError(friendlyWalletError(e));
    }
  }, [kit, refreshNetwork]);

  const disconnect = useCallback(async () => {
    if (pk) {
      await pkKitInstance?.disconnect();
      setPk(null);
      return;
    }
    if (!kit) return;
    await kit.disconnect();
    setAddress(null);
    setNetworkPassphrase(null);
  }, [kit, pk]);

  const owner = pk ? pk.contractId : address;
  // Bumped by refreshSandbox(): the effect below refetches (setState only in the fetch callback).
  const [sandboxTick, setSandboxTick] = useState(0);
  useEffect(() => {
    if (!owner) return; // a stale value is hidden below (sandbox.owner !== owner)
    let live = true;
    fetch(`/api/passkey/vault?owner=${encodeURIComponent(owner)}`)
      .then((r) => r.json() as Promise<Omit<SandboxInfo, "owner">>)
      .then((j) => {
        if (live) setSandbox({ owner, vault: j.vault, funded: j.funded, usdc: j.usdc, exists: j.exists, keeper: j.keeper, faucet: j.faucet ?? null });
      })
      .catch(() => {
        /* keep the last value */
      });
    return () => {
      live = false;
    };
  }, [owner, sandboxTick]);
  const refreshSandbox = useCallback(async () => {
    setSandboxTick((t) => t + 1);
    if (pk) await loadPasskey(pk.contractId);
  }, [pk, loadPasskey]);

  const passkey = useMemo<PasskeySession | null>(
    () =>
      pk && {
        ...pk,
        submit: async <T,>(tx: contract.AssembledTransaction<T>) => {
          const k = await getPkKit();
          const { hash } = await sponsorAssembled(k, tx);
          // The kit's result carries the hash only; the return value is the simulated one.
          return { hash, result: tx.result };
        },
      },
    [pk],
  );

  const value = useMemo<WalletState>(
    () => ({
      ready: kit !== null,
      address: passkey ? passkey.contractId : address,
      networkPassphrase: passkey ? TESTNET_PASSPHRASE : networkPassphrase,
      wrongNetwork: !passkey && address !== null && networkPassphrase !== null && networkPassphrase !== TESTNET_PASSPHRASE,
      error,
      connect,
      disconnect,
      kit,
      passkey,
      connectPasskey,
      refreshPasskey,
      busy,
      sandbox: sandbox && sandbox.owner === owner ? sandbox : null,
      refreshSandbox,
    }),
    [kit, address, networkPassphrase, error, connect, disconnect, passkey, connectPasskey, refreshPasskey, busy, sandbox, owner, refreshSandbox],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be used inside <WalletProvider>");
  return v;
}

export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
