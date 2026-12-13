"use client";
// Client-side shapes of /api/state and /api/oracle (bigint fields arrive as decimal strings,
// see src/server/json.ts) and a small polling fetch hook. No data library: one hook is enough.
import { useCallback, useEffect, useRef, useState } from "react";
import { currentVault, withVault } from "./vaultParam";

export type Big = string; // bigint as decimal string

/** "paid" exists only in the UI (rows built from Paid events); the engine ladder never returns it. */
export type CoveredBy = "liquid" | "deployed" | "short" | "paid";

export interface LadderRowJson {
  id: number;
  k: number;
  due: Big;
  local: Big;
  usdc: Big;
  reserve: Big;
  cumulative: Big;
  coveredBy: CoveredBy;
  inHorizon: boolean;
  /** Paid rows only: payment tx and on-chain paid_at (vault clock). */
  txHash?: string;
  paidAt?: Big;
}

export interface ObligationJson {
  id: number;
  payee: string;
  currency: string;
  amount_local: Big;
  local_decimals: number;
  first_due: Big;
  interval_secs: Big;
  count: number;
  paid_count: number;
  indexation_bps: number;
  created_at: Big;
  memo: string;
  status: string;
}

export interface PriceJson {
  price: Big;
  decimals: number;
  timestamp: Big;
}

export interface StateJson {
  network: string;
  vault: string;
  demoMode: boolean;
  /** Vault clock (includes the demo time offset), unix seconds. */
  now: Big;
  contracts: { vault: string; priceAdapter: string; mockOracle: string; mockYield: string; usdc: string };
  /** Demo vaults: main (Chile, seeded) and Türkiye mode (yield off), null if not set up. */
  vaults: { main: string; tr: string | null };
  /** main / tr = seeded demo vaults; sandbox = a visitor's vault created by /api/passkey/vault. */
  kind: "main" | "tr" | "sandbox" | "other";
  /** Who may move the demo clock besides the owner (the keeper once set), or null. */
  demoOperator: string | null;
  /** Seeded demo landlord address (default payee for a sandbox rent), or null. */
  demoLandlord: string | null;
  owner: string;
  /** Owner's wallet USDC balance; null if unreadable. */
  ownerUsdc: Big | null;
  agent: string | null;
  breaker: boolean;
  policy: {
    horizonSecs: Big;
    haircutBps: number;
    buffer: Big;
    maxDeployBps: number;
    minHaircutBps: number;
    payLeadSecs: Big;
    yieldEnabled: boolean;
  };
  liquid: Big;
  deployed: Big;
  totalAssets: Big;
  /** On-chain required_reserve(); null when it reverts (requiredError says why). */
  required: Big | null;
  requiredError: string | null;
  requiredEngine: Big;
  stalePrices: string[];
  /** Prices of currencies with active obligations (checked, or unchecked if stale). */
  prices: Record<string, PriceJson>;
  obligations: ObligationJson[];
  ladder: LadderRowJson[];
  runway: { days: number; firstShortDue?: Big };
  investable: Big;
}

export interface OracleRowJson {
  currency: string;
  price: Big;
  decimals: number;
  timestamp: number;
  ageSecs: number;
  source: string;
  mainnet: { price: Big; timestamp: number } | null;
}

export interface Fetched<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** Time of the last successful fetch (ms). */
  updatedAt: number | null;
  reload: () => void;
}

/** GET `url` as JSON when `enabled`, then every `refreshMs`. Keeps the last good data on errors. */
export function useApi<T>(url: string, { enabled = true, refreshMs = 30_000 } = {}): Fetched<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const inflight = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const run = async () => {
      inflight.current?.abort();
      const ac = new AbortController();
      inflight.current = ac;
      setLoading(true);
      try {
        const res = await fetch(withVault(url, currentVault()), { signal: ac.signal, cache: "no-store" });
        const body = (await res.json()) as T & { error?: string };
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
        setData(body);
        setError(null);
        setUpdatedAt(Date.now());
      } catch (e) {
        if (ac.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    };
    void run();
    const id = refreshMs > 0 ? setInterval(() => void run(), refreshMs) : undefined;
    return () => {
      clearInterval(id);
      inflight.current?.abort();
    };
  }, [url, enabled, refreshMs, tick]);

  return { data, error, loading, updatedAt, reload };
}
