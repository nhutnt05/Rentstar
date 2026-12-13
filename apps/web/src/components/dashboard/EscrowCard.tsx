"use client";
// Trustless Work escrow status per month on /app (docs/04, docs/03 §6). "Funded" = the vault's
// pay() sent that month's USDC to the escrow (paid_count + Paid event tx); approved / released =
// the escrow contract's milestone flags (read on-chain via /api/escrows). The owner (approver and
// release signer) can approve + release a funded month: two wallet signatures.
import Link from "next/link";
import { useState } from "react";
import { AmountUsdc } from "@/components/Amount";
import { AddressLink, TxLink } from "@/components/TxLink";
import type { EventRow } from "@/lib/activity";
import { useApi, type ObligationJson, type StateJson } from "@/lib/api";
import { monthRows, nextSteps, type EscrowJson, type MonthRow, type MonthState } from "@/lib/escrow";
import { formatDate } from "@/lib/format";
import { twSignAndSubmit } from "@/lib/twClient";
import { useWallet } from "@/lib/wallet";
import { Card } from "./Card";

const BADGE: Record<MonthState, { label: string; icon: string; cls: string }> = {
  scheduled: { label: "Scheduled", icon: "○", cls: "bg-navy-700 text-slate-200" },
  funded: { label: "Funded", icon: "◐", cls: "bg-gold-500/15 text-gold-300" },
  approved: { label: "Approved", icon: "◑", cls: "bg-gold-500/25 text-gold-200" },
  released: { label: "Released", icon: "✓", cls: "bg-covered/15 text-green-200" },
};

export function EscrowCard({ s, events, version, onDone }: { s: StateJson; events: EventRow[]; version: number; onDone: () => void }) {
  const w = useWallet();
  const data = useApi<{ escrows: Record<string, EscrowJson> }>(`/api/escrows?vault=${s.vault}&v=${version}`, { refreshMs: 60_000 });
  const backed = s.obligations.filter((o) => data.data?.escrows[o.payee]);
  if (data.error) {
    return (
      <Card title="Rent escrow (Trustless Work)" className="lg:col-span-2">
        <p className="text-sm text-amber-200">Escrow status unavailable: {data.error}</p>
      </Card>
    );
  }
  if (!data.data) return null; // no skeleton: most vaults have no escrow payee
  if (backed.length === 0) return null;
  const canSign = Boolean(w.address && w.address === s.owner && w.kit && !w.passkey && !w.wrongNetwork); // TW needs a G-address source: Freighter only
  const paidTx = new Map<string, string>();
  for (const e of events) {
    if (e.name !== "Paid") continue;
    const d = e.data as { id: number; k: number };
    paidTx.set(`${d.id}:${d.k}`, e.txHash);
  }
  return (
    <div className="space-y-5 lg:col-span-2">
      {backed.map((o) => (
        <EscrowTable
          key={o.id}
          s={s}
          o={o}
          e={data.data!.escrows[o.payee]!}
          paidTx={paidTx}
          canSign={canSign}
          onDone={() => {
            data.reload();
            onDone();
          }}
        />
      ))}
    </div>
  );
}

function EscrowTable({
  s,
  o,
  e,
  paidTx,
  canSign,
  onDone,
}: {
  s: StateJson;
  o: ObligationJson;
  e: EscrowJson;
  paidTx: Map<string, string>;
  canSign: boolean;
  onDone: () => void;
}) {
  const w = useWallet();
  const rows = monthRows(o, e);
  const deposit = e.milestones[0];
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<{ k: number; msg: string } | null>(null);
  const [released, setReleased] = useState<Record<number, string>>({});

  const act = async (r: MonthRow) => {
    if (!w.address || !w.kit) return;
    setBusy(r.k);
    setErr(null);
    try {
      for (const step of nextSteps(r)) {
        const res = await twSignAndSubmit(s.vault, w.address, w.kit, { action: step, escrow: e.contractId, milestone: r.milestone });
        if (step === "release") setReleased((x) => ({ ...x, [r.k]: res.hash }));
      }
      onDone();
    } catch (x) {
      setErr({ k: r.k, msg: (x as Error).message });
      onDone();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title={`Rent escrow (Trustless Work) · obligation #${o.id}`}
      aside={<span className="rounded-md bg-gold-500/15 px-2 py-0.5 text-xs font-medium text-gold-300">Testnet</span>}
    >
      <p className="text-sm text-slate-300">
        Escrow <AddressLink address={e.contractId} /> → landlord <AddressLink address={e.receiver} /> (
        <Link href={`/landlord/${e.contractId}`} className="text-gold-300 hover:underline">
          landlord&apos;s view
        </Link>
        ) · balance{" "}
        {e.balance === null ? "unknown" : <AmountUsdc value={BigInt(e.balance)} />}
        {deposit && (
          <>
            {" "}
            · deposit milestone <AmountUsdc value={BigInt(deposit.amount)} /> ({deposit.released ? "released" : "held until lease end"})
          </>
        )}
      </p>
      <p className="mt-1 text-xs text-slate-400">
        Funded = the vault paid that month into the escrow. Milestones were fixed at today&apos;s rate when the escrow was
        created; on release the landlord gets the milestone minus Trustless Work&apos;s 0.3% fee, and any FX difference
        stays in the escrow until lease end.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-slate-400">
            <tr>
              <th className="py-1 pr-3 font-normal">Month</th>
              <th className="py-1 pr-3 font-normal">Due</th>
              <th className="py-1 pr-3 text-right font-normal">Milestone</th>
              <th className="py-1 pr-3 font-normal">Status</th>
              <th className="py-1 pr-3 font-normal">Links</th>
              <th className="py-1 font-normal">
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const b = BADGE[r.state];
              const paid = paidTx.get(`${o.id}:${r.k}`);
              const steps = nextSteps(r);
              return (
                <tr key={r.k} className="border-t border-navy-800">
                  <td className="py-2 pr-3 text-white">{r.k + 1}</td>
                  <td className="py-2 pr-3 text-slate-300">{formatDate(r.due)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-white">
                    <AmountUsdc value={r.amount} />
                  </td>
                  <td className="py-2 pr-3">
                    <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${b.cls}`}>
                      <span aria-hidden>{b.icon} </span>
                      {b.label}
                    </span>
                  </td>
                  <td className="space-x-2 py-2 pr-3 text-xs">
                    {paid && <TxLink hash={paid} label="paid" />}
                    {released[r.k] && <TxLink hash={released[r.k]!} label="released" />}
                  </td>
                  <td className="py-2 text-right">
                    {steps.length > 0 && (
                      <button
                        onClick={() => void act(r)}
                        disabled={!canSign || busy !== null}
                        title={canSign ? undefined : "Connect the owner's wallet (approver and release signer)"}
                        className="rounded-full bg-gold-400 px-3 py-1 text-xs font-semibold text-navy-950 hover:bg-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy === r.k ? "Signing…" : steps.length === 2 ? "Approve & release" : "Release"}
                      </button>
                    )}
                    {err?.k === r.k && (
                      <p className="mt-1 text-xs text-amber-200" role="alert">
                        {err.msg}
                      </p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
