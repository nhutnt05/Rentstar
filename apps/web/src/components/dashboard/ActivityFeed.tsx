"use client";
// Activity feed (docs/04 §8): vault contract events (RPC getEvents) + keeper log, newest first,
// each event row with its transaction link (stellar.expert testnet).
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { PaidStamp } from "@/components/PaidStamp";
import { TxLink } from "@/components/TxLink";
import type { ActivityJson, EventRow, KeeperLogEntry } from "@/lib/activity";
import { formatAge, formatBps, formatDate, formatDateTime, formatLocal, formatUsdc } from "@/lib/format";
import { Card } from "./Card";

const SHOW = 12;
const DAY = 86_400n;
const usdc = (v: unknown) => formatUsdc(String(v ?? "0"));

type D = Record<string, unknown>;

/** Icon + sentence for one vault event. Numbers are formatted from the exact on-chain values. */
export function describeEvent(e: EventRow): { icon: string; text: ReactNode } {
  const d = e.data as D;
  switch (e.name) {
    case "Deposited":
      return { icon: "↓", text: <>Deposit <b className="text-white">+{usdc(d.amount)}</b></> };
    case "Withdrawn":
      return { icon: "↑", text: <>Withdrawal <b className="text-white">−{usdc(d.amount)}</b></> };
    case "ObligationAdded": {
      const o = d.obligation as D;
      const interval = BigInt(String(o.interval_secs ?? "0"));
      return {
        icon: "＋",
        text: (
          <>
            Obligation #{String(d.id)} added: {formatLocal(String(o.amount_local), Number(o.local_decimals), String(o.currency))}{" "}
            {interval === 0n ? "one-time" : `× ${String(o.count)}, every ${(interval / DAY).toString()} days`}
          </>
        ),
      };
    }
    case "ObligationCancelled":
      return { icon: "✕", text: <>Obligation #{String(d.id)} cancelled (owner + payee signed)</> };
    case "Deployed":
      return { icon: "↗", text: <>Moved {usdc(d.amount)} into the yield pool</> };
    case "Recalled":
      return { icon: "↺", text: <>Recalled {usdc(d.amount)} from the yield pool</> };
    case "TopUpRequired": {
      const fd = BigInt(String(d.first_due ?? "0"));
      return {
        icon: "⚠",
        text: (
          <>
            <b className="text-red-200">Top-up required:</b> {formatUsdc(String(d.shortfall), { rounding: "ceil" })}
            {fd > 0n ? ` before ${formatDate(fd)}` : " (buffer)"}
          </>
        ),
      };
    }
    case "Paid":
      return {
        icon: "✓",
        text: (
          <>
            Rent paid: obligation #{String(d.id)}, payment {Number(d.k) + 1} (due {formatDate(String(d.due))}) —{" "}
            <b className="text-white">{usdc(d.usdc)}</b> <PaidStamp hash={e.txHash} className="ml-1" />{" "}
            <Link href={`/receipt/${e.txHash}`} className="ml-1 text-xs text-gold-300 hover:underline">
              Receipt
            </Link>
          </>
        ),
      };
    case "AgentExecuted": {
      const p = d.params as D;
      const parts = [`haircut ${formatBps(Number(p.haircut_bps))}`, `window ${(BigInt(String(p.horizon_secs)) / DAY).toString()} d`];
      if (p.deploy_adapter) parts.push(`deploy ${usdc(p.deploy_amount)}`);
      if (p.recall_adapter) parts.push(`recall ${usdc(p.recall_amount)}`);
      return { icon: "🤖", text: <>Agent proposal executed: {parts.join(", ")}</> };
    }
    case "BreakerSet":
      return { icon: d.on ? "⛔" : "▶", text: d.on ? <>Circuit breaker <b className="text-white">ON</b>: no new deploys</> : <>Circuit breaker reset</> };
    case "PolicySet":
      return {
        icon: "⚙",
        text: (
          <>
            Policy: window {(BigInt(String(d.horizon_secs)) / DAY).toString()} d, haircut {formatBps(Number(d.haircut_bps))}, buffer{" "}
            {usdc(d.buffer)}, max in yield {formatBps(Number(d.max_deploy_bps))}
          </>
        ),
      };
    default:
      return { icon: "•", text: <>Contract event {e.name}</> };
  }
}

type Item = { t: number; key: string; event?: EventRow; keeper?: KeeperLogEntry };

/** `now`: when the data was fetched (ms), the reference for "5 min ago". */
export function ActivityFeed({ a, now }: { a: ActivityJson; now: number }) {
  const [all, setAll] = useState(false);
  const items: Item[] = [
    ...a.events.map((e) => ({ t: Date.parse(e.at), key: e.id, event: e })),
    ...a.keeper.map((k, i) => ({ t: Date.parse(k.ts), key: `k${i}-${k.ts}`, keeper: k })),
  ].sort((x, y) => y.t - x.t);
  const shown = all ? items : items.slice(0, SHOW);

  return (
    <Card
      title="Activity"
      aside={
        <span className="text-xs text-slate-400">
          contract events + keeper log ·{" "}
          <Link href={`/record/${a.vault}`} className="text-gold-300 hover:underline">
            rent record
          </Link>
        </span>
      }
    >
      {items.length === 0 ? (
        <p className="text-slate-400">No activity yet.</p>
      ) : (
        <ol className="divide-y divide-navy-800">
          {shown.map((it) => (
            <li key={it.key} className="flex items-start gap-3 py-2.5 text-sm">
              {it.event ? <EventLine e={it.event} /> : <KeeperLine k={it.keeper!} />}
              <time
                className="ml-auto shrink-0 text-xs whitespace-nowrap text-slate-400"
                dateTime={new Date(it.t).toISOString()}
                title={formatDateTime(Math.floor(it.t / 1000))}
              >
                {formatAge(Math.max(0, (now - it.t) / 1000))}
              </time>
            </li>
          ))}
        </ol>
      )}
      {items.length > SHOW && (
        <button onClick={() => setAll((x) => !x)} className="mt-2 text-sm text-gold-300 hover:text-gold-400">
          {all ? "Show less" : `Show all ${items.length}`}
        </button>
      )}
    </Card>
  );
}

function EventLine({ e }: { e: EventRow }) {
  const { icon, text } = describeEvent(e);
  return (
    <>
      <span className="w-5 shrink-0 text-center" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 text-slate-300">
        {text}
        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
          {e.by === "keeper" && <span className="rounded bg-navy-700 px-1.5 text-slate-200">by keeper</span>}
          <TxLink hash={e.txHash} />
        </span>
      </span>
    </>
  );
}

function KeeperLine({ k }: { k: KeeperLogEntry }) {
  return (
    <>
      <span className="w-5 shrink-0 text-center" aria-hidden>
        ⏱
      </span>
      <span className="min-w-0 text-slate-400">
        Keeper {k.action}
        {k.id !== undefined ? ` #${k.id}` : ""}: {k.result}
        <span className="mt-0.5 block text-xs">no transaction sent</span>
      </span>
    </>
  );
}
