"use client";
// Shared frame for owner-action pages: connect gate, loading, owner/network banners.
import type { ReactNode } from "react";
import { Banner, NotConnected, PageShell, type GateWhat } from "@/components/AppChrome";
import { SkeletonCard } from "@/components/dashboard/Card";
import { PasskeySetup } from "@/components/PasskeyPanel";
import { AddressLink } from "@/components/TxLink";
import type { StateJson } from "@/lib/api";
import Link from "next/link";
import { useReadOnlyParam } from "@/lib/readonly";
import { switchVault } from "@/lib/vaultParam";
import { useOwnerVault } from "./useOwnerVault";

export type OwnerCtx = ReturnType<typeof useOwnerVault> & { s: StateJson };

export function OwnerPage({ title, what, children }: { title: string; what: GateWhat; children: (ctx: OwnerCtx) => ReactNode }) {
  const readOnly = useReadOnlyParam();
  const ctx = useOwnerVault(readOnly);
  const { w, state, s } = ctx;
  if (!w.ready && !readOnly) return <PageShell title={title}><SkeletonCard title={title} /></PageShell>;
  if (!w.address && !readOnly) return <PageShell title={title}><NotConnected onConnect={() => void w.connect()} what={what} /></PageShell>;
  return (
    <PageShell title={title}>
      <PasskeySetup />
      {state.error && (
        <Banner tone="red">
          Could not read the vault: {state.error}.{" "}
          <button className="underline" onClick={state.reload}>Retry</button>
        </Banner>
      )}
      {s && !w.address && (
        <Banner tone="slate">Read-only preview: forms and previews work, signing needs the owner&apos;s wallet.</Banner>
      )}
      {s && w.address && !ctx.isOwner && !w.passkey && (
        <Banner tone="amber">
          Only the vault owner can sign these actions. Connected: <AddressLink address={w.address!} />, owner:{" "}
          <AddressLink address={s.owner} />.{" "}
          {w.sandbox?.vault && w.sandbox.vault !== s.vault ? (
            <button
              onClick={() => switchVault(w.sandbox!.vault!)}
              className="ml-1 inline-block rounded-md bg-gold-400 px-3 py-1 font-semibold text-navy-950 hover:bg-gold-300"
            >
              Open your vault
            </button>
          ) : (
            <Link href="/app" className="underline">
              Get a vault of your own (Try it yourself, on the dashboard)
            </Link>
          )}
        </Banner>
      )}
      {w.wrongNetwork && <Banner tone="red">Switch your wallet to Stellar TESTNET to sign.</Banner>}
      {s ? children({ ...ctx, s }) : !state.error && <SkeletonCard title={title} lines={4} />}
    </PageShell>
  );
}
