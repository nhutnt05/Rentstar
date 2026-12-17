"use client";
// /app dashboard (docs/04 §/app): runway, reserve gauge, cash ladder, FX — all from /api/state and
// /api/oracle (chain views + engine). Data loads only once a wallet is connected.
import Link from "next/link";
import { useState } from "react";
import { Banner, NotConnected, PageShell } from "@/components/AppChrome";
import { PasskeySetup } from "@/components/PasskeyPanel";
import { SandboxGuide } from "@/components/sandbox/SandboxGuide";
import { AddressLink } from "@/components/TxLink";
import { useApi, type OracleRowJson, type StateJson } from "@/lib/api";
import { ServiceStatus } from "./ServiceStatus";
import type { ActivityJson } from "@/lib/activity";
import { formatDate, formatDateTime, formatUsdc } from "@/lib/format";
import { useReadOnlyParam, useUrlParam } from "@/lib/readonly";
import { switchVault } from "@/lib/vaultParam";
import { useWallet } from "@/lib/wallet";
import { ActivityFeed } from "./ActivityFeed";
import { SkeletonBlock, SkeletonCard } from "./Card";
import { paidRows, topUpNeeded } from "./derive";
import { DemoPanel } from "./DemoPanel";
import { EscrowCard } from "./EscrowCard";
import { FxCard } from "./FxCard";
import { JudgeTour } from "./JudgeTour";
import { LadderTimeline } from "./LadderTimeline";
import { ProposalPanel } from "./ProposalPanel";
import { ReserveGauge } from "./ReserveGauge";
import { RunwayCard } from "./RunwayCard";
import { StressTable } from "./StressTable";
import type { StressJson } from "./stressStatus";

export function Dashboard() {
  const w = useWallet();
  // Read-only preview without a wallet (judges without Freighter): button below or /app?readonly.
  const [previewClicked, setReadOnly] = useState(false);
  const readOnlyParam = useReadOnlyParam();
  const tourParam = useUrlParam("tour") !== null;
  const readOnly = previewClicked || readOnlyParam;
  const connected = Boolean(w.address) || readOnly;
  const state = useApi<StateJson>("/api/state", { enabled: connected });
  const oracle = useApi<{ rows: OracleRowJson[] }>("/api/oracle", { enabled: connected, refreshMs: 60_000 });
  const stress = useApi<StressJson>("/api/stress", { enabled: connected });
  const demo = useApi<{ enabled: boolean; poolPaused?: boolean; keeper?: string }>("/api/demo", { enabled: connected, refreshMs: 0 });
  const activity = useApi<ActivityJson>("/api/activity", { enabled: connected, refreshMs: 60_000 });
  // Bumped after every action so the agent panel rebuilds its proposals from the new state.
  const [version, setVersion] = useState(0);
  const reloadAll = () => {
    setVersion((v) => v + 1);
    state.reload();
    activity.reload();
    oracle.reload();
    stress.reload();
    demo.reload();
  };

  if (!w.ready && !readOnly) return <PageShell title="Dashboard"><Skeletons /></PageShell>;
  if (!connected) {
    return (
      <PageShell title="Dashboard">
        <NotConnected onConnect={() => void w.connect()} onPreview={() => setReadOnly(true)} />
      </PageShell>
    );
  }

  const s = state.data;
  const events = activity.data?.events ?? [];
  const topUp = s ? topUpNeeded(s, events) : null;
  // Amount the owner must send: rounded UP to cents so the deposit is never short (format.ts).
  const topUpText = topUp ? formatUsdc(topUp.amount, { rounding: "ceil", unit: false }) : "";
  return (
    <PageShell
      title="Dashboard"
      header={
        s ? (
          <VaultHeader s={s} updatedAt={state.updatedAt} loading={state.loading || oracle.loading} onRefresh={reloadAll} />
        ) : (
          <SkeletonBlock className="h-5 w-72" />
        )
      }
    >
      {demo.data?.enabled ? <SandboxGuide s={s ?? null} events={events} onDone={reloadAll} /> : <PasskeySetup />}
      {state.error && (
        <Banner tone="red">
          Could not read the vault: {state.error}.{s ? " Showing the last data loaded." : ""}{" "}
          <button className="underline" onClick={state.reload}>Retry</button>
        </Banner>
      )}
      {s && !w.address && !demo.data?.enabled && (
        <Banner tone="slate">
          Read-only preview of the shared demo vault. To act yourself, sign in above and get a vault of your own.
        </Banner>
      )}
      {s && w.address && w.address !== s.owner && (
        <Banner tone="slate">
          This wallet is not the owner of this vault (owner <AddressLink address={s.owner} />). Read-only view.
          {w.sandbox?.vault && w.sandbox.vault !== s.vault && (
            <>
              {" "}
              <button className="font-semibold text-gold-300 underline hover:text-gold-400" onClick={() => switchVault(w.sandbox!.vault!)}>
                Open your vault
              </button>
            </>
          )}
        </Banner>
      )}
      {s && s.kind === "sandbox" && w.address === s.owner && (
        <Banner tone="slate">
          Your sandbox vault on testnet. Real contract, test money.{" "}
          <button className="font-semibold text-gold-300 underline hover:text-gold-400" onClick={() => switchVault(s.vaults.main)}>
            See the shared demo vault
          </button>
        </Banner>
      )}
      {s && !s.policy.yieldEnabled && (
        <Banner tone="slate">
          <span aria-hidden>🇹🇷 </span>
          <b>Yield off in TR mode (interest-like returns restricted).</b> This vault was created with{" "}
          <code>yield_enabled = false</code>: the contract refuses every deploy to yield (<code>YieldDisabled</code>), so all
          USDC stays liquid. Rent is indexed per contract year (TRY, +31.13% = the legal cap for Dec 2026).
        </Banner>
      )}
      {s && s.stalePrices.length > 0 && (
        <Banner tone="amber">
          <span aria-hidden>⚠ </span>Oracle price stale for {s.stalePrices.join(", ")}: the contract will refuse pay() and
          deploys until the relayer pushes a fresh price. Figures use the last known price.
        </Banner>
      )}

      {s && topUp && (
        <Banner tone="red">
          <span aria-hidden>⚠ </span>
          <b>Top-up required.</b>{" "}
          {topUp.reason === "short-after-recall"
            ? "Even after recalling everything from yield, the vault cannot cover the payments in the reserve window."
            : "The keeper could not recall from yield, so liquid USDC is below the reserve."}{" "}
          Deposit {topUpText} USDC{topUp.due !== null ? ` before ${formatDate(topUp.due)}` : ""}.{" "}
          <Link
            href={`/app/deposit?amount=${topUpText.replace(/,/g, "")}`}
            className="ml-1 inline-block rounded-md bg-gold-400 px-3 py-1 font-semibold text-navy-950 hover:bg-gold-300"
          >
            Deposit {topUpText} USDC
          </Link>
        </Banner>
      )}

      {s ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {demo.data?.enabled && s.vault === s.vaults.main && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold-400/30 bg-gold-400/5 px-4 py-3 lg:col-span-2">
              <p className="text-sm text-slate-200">
                New here? Six steps show a currency shock, a blocked withdrawal, an on-time payment and its public receipt.
              </p>
              <JudgeTour onDone={reloadAll} autoStart={tourParam} />
            </div>
          )}
          <div id="tour-summary" className="grid scroll-mt-24 gap-5 lg:col-span-2 lg:grid-cols-2">
            <RunwayCard s={s} />
            <ReserveGauge s={s} />
          </div>
          {demo.data?.enabled && (s.kind === "main" || s.kind === "tr" || (s.kind === "sandbox" && w.address === s.owner)) && (
            <div className="lg:col-span-2">
              <DemoPanel
                poolPaused={demo.data.poolPaused ?? null}
                onDone={reloadAll}
                vault={s.vault}
                kind={s.kind}
                clockReady={s.demoOperator !== null && s.demoOperator === demo.data.keeper}
              />
            </div>
          )}
          <div id="tour-ladder" className="scroll-mt-24 lg:col-span-2">
            <LadderTimeline s={s} paid={paidRows(events, s)} />
          </div>
          <EscrowCard s={s} events={events} version={version} onDone={reloadAll} />
          <div className="lg:col-span-2">
            <ProposalPanel readOnly={!w.address} version={version} onExecuted={reloadAll} />
          </div>
          <div className="lg:col-span-2">
            {stress.data ? (
              <StressTable stress={stress.data} s={s} />
            ) : stress.error ? (
              <Banner tone="amber">Stress test unavailable: {stress.error}</Banner>
            ) : (
              <SkeletonCard title="Stress test" lines={4} />
            )}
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
          <div id="tour-activity" className="scroll-mt-24 lg:col-span-2">
            {activity.data ? (
              <ActivityFeed a={activity.data} now={activity.updatedAt ?? 0} />
            ) : activity.error ? (
              <Banner tone="amber">Activity unavailable: {activity.error}</Banner>
            ) : (
              <SkeletonCard title="Activity" lines={4} />
            )}
          </div>
        </div>
      ) : state.error ? null : (
        <Skeletons />
      )}
    </PageShell>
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
      {!s.policy.yieldEnabled && <span className="rounded-md bg-navy-700 px-2 py-0.5 text-xs font-medium text-slate-200">Türkiye mode, yield off</span>}
      {s.vaults.tr && (
        <button
          onClick={() => switchVault(s.vault === s.vaults.tr ? s.vaults.main : s.vaults.tr!)}
          className="rounded-full border border-gold-400 px-3 py-0.5 text-xs font-semibold text-gold-300 hover:bg-gold-400/10"
        >
          {s.vault === s.vaults.tr ? "Back to the Chile vault" : "Try Türkiye mode"}
        </button>
      )}
      {s.demoMode && <span className="rounded-md bg-navy-700 px-2 py-0.5 text-xs font-medium text-slate-200">Demo mode</span>}
      {s.breaker && <span className="rounded-md bg-short/15 px-2 py-0.5 text-xs font-medium text-red-200">✕ Circuit breaker on</span>}
      <ServiceStatus />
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

