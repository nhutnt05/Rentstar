"use client";
// /app dashboard (docs/04 §/app): runway, reserve gauge, cash ladder, FX — all from /api/state and
// /api/oracle (chain views + engine). Data loads only once a wallet is connected.
import { useState, useSyncExternalStore } from "react";
import { AddressLink } from "@/components/TxLink";
import { useApi, type OracleRowJson, type StateJson } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { SkeletonBlock, SkeletonCard } from "./Card";
import { FxCard } from "./FxCard";
import { LadderTimeline } from "./LadderTimeline";
import { ReserveGauge } from "./ReserveGauge";
import { RunwayCard } from "./RunwayCard";

const noSubscribe = () => () => {};

export function Dashboard() {
  const w = useWallet();
  // Read-only preview without a wallet (judges without Freighter): button below or /app?readonly.
  const [previewClicked, setReadOnly] = useState(false);
  const readOnlyParam = useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(window.location.search).has("readonly"),
    () => false,
  );
  const readOnly = previewClicked || readOnlyParam;
  const connected = Boolean(w.address) || readOnly;
  const state = useApi<StateJson>("/api/state", { enabled: connected });
  const oracle = useApi<{ rows: OracleRowJson[] }>("/api/oracle", { enabled: connected, refreshMs: 60_000 });

  if (!w.ready && !readOnly) return <Shell><Skeletons /></Shell>;
  if (!connected) {
    return (
      <Shell>
        <NotConnected onConnect={() => void w.connect()} onPreview={() => setReadOnly(true)} />
      </Shell>
    );
  }

  const s = state.data;
  return (
    <Shell
      header={
        s ? (
          <VaultHeader s={s} updatedAt={state.updatedAt} loading={state.loading || oracle.loading} onRefresh={() => {
            state.reload();
            oracle.reload();
          }} />
        ) : (
          <SkeletonBlock className="h-5 w-72" />
        )
      }
    >
      {state.error && (
        <Banner tone="red">
          Could not read the vault: {state.error}.{s ? " Showing the last data loaded." : ""}{" "}
          <button className="underline" onClick={state.reload}>Retry</button>
        </Banner>
      )}
      {s && !w.address && (
        <Banner tone="slate">
          Read-only preview of the demo vault. Connect the owner&apos;s wallet to act on it.
        </Banner>
      )}
      {s && w.address && w.address !== s.owner && (
        <Banner tone="slate">
          This wallet is not the owner of this vault (owner <AddressLink address={s.owner} />). Read-only view.
        </Banner>
      )}
      {s && s.stalePrices.length > 0 && (
        <Banner tone="amber">
          <span aria-hidden>⚠ </span>Oracle price stale for {s.stalePrices.join(", ")}: the contract will refuse pay() and
          deploys until the relayer pushes a fresh price. Figures use the last known price.
        </Banner>
      )}

      {s ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <RunwayCard s={s} />
          <ReserveGauge s={s} />
          <div className="lg:col-span-2">
            <LadderTimeline s={s} />
          </div>
          <div className="lg:col-span-2">
            {oracle.data ? (
              <FxCard rows={oracle.data.rows} stale={s.stalePrices} />
            ) : oracle.error ? (
              <Banner tone="amber">FX rates unavailable: {oracle.error}</Banner>
            ) : (
              <SkeletonCard title="FX rates" lines={2} />
            )}
          </div>
        </div>
      ) : state.error ? null : (
        <Skeletons />
      )}
    </Shell>
  );
}

function Shell({ header, children }: { header?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold text-white">Dashboard</h1>
        {header}
      </div>
      <div className="space-y-4">{children}</div>
    </main>
  );
}

function VaultHeader({ s, updatedAt, loading, onRefresh }: { s: StateJson; updatedAt: number | null; loading: boolean; onRefresh: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300">
      <span>
        Vault <AddressLink address={s.vault} />
      </span>
      <button
        className="rounded px-1 text-slate-400 hover:text-slate-200"
        title="Copy vault address"
        onClick={() => void navigator.clipboard.writeText(s.vault)}
      >
        Copy
      </button>
      <span className="rounded-md bg-gold-500/15 px-2 py-0.5 text-xs font-semibold text-gold-300">TESTNET</span>
      {s.demoMode && <span className="rounded-md bg-navy-700 px-2 py-0.5 text-xs font-semibold text-slate-200">DEMO MODE</span>}
      {s.breaker && <span className="rounded-md bg-short/15 px-2 py-0.5 text-xs font-semibold text-red-200">✕ BREAKER ON</span>}
      <span className="text-xs text-slate-400" title={`Vault clock: ${formatDateTime(s.now)}`}>
        {updatedAt ? `Updated ${new Date(updatedAt).toLocaleTimeString("en-US", { hour12: false })}` : ""}
      </span>
      <button onClick={onRefresh} disabled={loading} className="text-xs text-gold-300 hover:text-gold-400 disabled:opacity-50">
        {loading ? "Refreshing…" : "Refresh"}
      </button>
    </div>
  );
}

function Skeletons() {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <SkeletonCard title="Runway" />
      <SkeletonCard title="Reserve" />
      <SkeletonCard title="Cash ladder" lines={6} className="lg:col-span-2" />
      <SkeletonCard title="FX rates" lines={2} className="lg:col-span-2" />
    </div>
  );
}

function NotConnected({ onConnect, onPreview }: { onConnect: () => void; onPreview: () => void }) {
  return (
    <section className="rounded-2xl border border-navy-800 bg-navy-900 p-10 text-center">
      <p className="text-4xl" aria-hidden>⭐</p>
      <h2 className="mt-3 text-xl font-semibold text-white">Connect your wallet to see your vault</h2>
      <p className="mx-auto mt-2 max-w-md text-slate-300">
        Rentstar reads your rent reserve, upcoming payments and FX rates from Stellar testnet. Use Freighter set to
        Testnet.
      </p>
      <button
        onClick={onConnect}
        className="mt-6 rounded-full bg-gold-400 px-5 py-2.5 font-semibold text-navy-950 hover:bg-gold-300"
      >
        Connect wallet
      </button>
      <p className="mt-4">
        <button onClick={onPreview} className="text-sm text-gold-300 underline-offset-2 hover:underline">
          No wallet? View the demo vault read-only
        </button>
      </p>
    </section>
  );
}

function Banner({ tone, children }: { tone: "red" | "amber" | "slate"; children: React.ReactNode }) {
  const cls = {
    red: "bg-short/10 text-red-200 border-short/30",
    amber: "bg-risk/10 text-amber-200 border-risk/30",
    slate: "bg-navy-800 text-slate-200 border-navy-700",
  }[tone];
  return (
    <div role={tone === "slate" ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  );
}
