"use client";
// Demo operator controls (DEMO_MODE only). Server routes sign with the relayer / keeper keys;
// the browser never signs these and the server never holds the owner's key.
// main vault: shock (+ undo), clocks, keeper, pool. TR / a visitor's sandbox vault: its own clock and
// the keeper only (the oracle and the pool are shared, so they stay on the main vault, docs/10 §7).
import { useState } from "react";
import { Card } from "./Card";
import { TxLink } from "@/components/TxLink";
import { inverseBps } from "@/lib/sandbox";

interface DemoResult {
  ok: boolean;
  message: string;
  txs: { label: string; hash: string }[];
}

type Act = { key: string; label: string; url: string; body?: unknown; hint: string };

const SHOCK_BPS = 1200;

export function DemoPanel({
  poolPaused,
  onDone,
  vault,
  kind,
  clockReady,
}: {
  poolPaused: boolean | null;
  onDone: () => void;
  vault: string;
  kind: "main" | "tr" | "sandbox";
  /** The keeper is this vault's demo operator (set_demo_operator), so its clock can move. */
  clockReady: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<{ label: string; r: DemoResult } | null>(null);
  /** Shocks applied from this panel and not undone yet (main vault only). */
  const [shocks, setShocks] = useState(0);
  const main = kind === "main";

  const acts: Act[] = [
    ...(main
      ? [
          { key: "shock", label: "Shock: CLP +12%", url: "/api/demo/shock", body: { currency: "CLP", bps: SHOCK_BPS }, hint: "peso strengthens: rent costs more USDC (shared mock oracle)" },
          ...(shocks > 0
            ? [{ key: "undo", label: "Undo shock", url: "/api/demo/shock", body: { currency: "CLP", bps: inverseBps(SHOCK_BPS) }, hint: "back to the Reflector price (±0.01%)" }]
            : []),
        ]
      : []),
    { key: "week", label: "+7 days", url: "/api/demo/time", body: { days: 7, vault }, hint: main ? "vault + pool clocks" : "this vault's clock" },
    { key: "due", label: "Jump to next due", url: "/api/demo/time", body: { to: "next-due", vault }, hint: "into the 3-day pay window" },
    { key: "keeper", label: "Run keeper now", url: "/api/demo/keeper", body: { vault }, hint: "pay due rent, rebalance" },
    ...(main
      ? [
          {
            key: "pool",
            label: poolPaused ? "Unpause pool" : "Pause pool",
            url: "/api/demo/pool",
            body: { paused: !poolPaused },
            hint: poolPaused ? "recalls work again" : "recalls from yield fail",
          },
        ]
      : []),
  ];

  async function run(a: Act) {
    setBusy(a.key);
    try {
      const res = await fetch(a.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: a.body === undefined ? undefined : JSON.stringify(a.body),
      });
      const j = (await res.json().catch(() => ({}))) as Partial<DemoResult> & { error?: string };
      if (res.ok && a.key === "shock") setShocks((n) => n + 1);
      if (res.ok && a.key === "undo") setShocks((n) => Math.max(0, n - 1));
      setLast({
        label: a.label,
        r: res.ok ? { ok: j.ok ?? true, message: j.message ?? "", txs: j.txs ?? [] } : { ok: false, message: j.error ?? `HTTP ${res.status}`, txs: [] },
      });
      onDone();
    } catch (e) {
      setLast({ label: a.label, r: { ok: false, message: String(e), txs: [] } });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="Demo controls" aside={<span className="rounded-md bg-navy-700 px-2 py-0.5 text-xs font-medium text-slate-200">Testnet only</span>}>
      <div className="flex flex-wrap gap-3">
        {acts.map((a) => (
          <button
            key={a.key}
            onClick={() => void run(a)}
            disabled={busy !== null || (a.key === "pool" && poolPaused === null) || ((a.key === "week" || a.key === "due") && !clockReady)}
            title={a.hint}
            className="rounded-full border border-gold-400/60 px-4 py-2 text-sm font-semibold text-gold-300 hover:bg-gold-400/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === a.key ? "Working…" : a.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-400">
        Testnet only. Signed by the server&apos;s relayer key (mock oracle and pool admin) and keeper key (vault demo
        clock operator); never by your wallet. Each action waits for the ledger (~5–10 s).
        {main && " Shocks move the shared mock oracle, so every vault sees them until you undo them."}
        {!main && " Shocks and the pool are shared, so they live on the demo vault."}
        {!clockReady && " The clock buttons need the owner's one-time “Allow the demo clock” signature."}
      </p>
      {last && (
        <div
          role="status"
          className={`mt-3 rounded-lg px-3 py-2 text-sm ${last.r.ok ? "bg-covered/10 text-green-200" : "bg-short/10 text-red-200"}`}
        >
          <span aria-hidden>{last.r.ok ? "✓ " : "✕ "}</span>
          <b>{last.label}:</b> {last.r.message}{" "}
          {last.r.txs.map((t) => (
            <span key={t.hash} className="mr-2 whitespace-nowrap">
              <TxLink hash={t.hash} label={t.label} />
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
