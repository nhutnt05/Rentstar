// /verify — "don't trust us, check the chain" (Day 11 feature 4). Each claim Rentstar makes is
// paired with something a judge can open on stellar.expert: live contract reads, the agent's
// proposals the contract reverted, the keeper's payments, the contracts' TTL and the last smoke run.
// Judge-facing, English only (docs/04 Languages).
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { addressUrl, txUrl } from "@/components/TxLink";
import { formatUsdc } from "@/lib/format";
import { readVerify, type LiveVault } from "@/server/verify";

export const metadata: Metadata = { title: "Verify — Rentstar" };

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;
/** Testnet closes a ledger about every 5 s (display only). */
const LEDGER_SECS = 5;
const RECEIPT_WINDOW_MS = 6 * 86_400_000; // receipts read Paid events the RPC still serves (~7 days)

function day(ts: string): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }) + " UTC";
}

function Tx({ hash }: { hash: string }) {
  return (
    <a href={txUrl(hash)} target="_blank" rel="noopener noreferrer" className="font-mono text-gold-300 hover:underline">
      {short(hash)}
    </a>
  );
}

function Addr({ id }: { id: string }) {
  return (
    <a href={addressUrl(id)} target="_blank" rel="noopener noreferrer" className="font-mono text-gold-300 hover:underline">
      {short(id)}
    </a>
  );
}

function Claim({ n, title, verdict, children }: { n: number; title: string; verdict: "ok" | "warn" | "none"; children: ReactNode }) {
  const badge =
    verdict === "ok"
      ? "bg-covered/15 text-green-200"
      : verdict === "warn"
        ? "bg-risk/15 text-amber-200"
        : "bg-navy-800 text-slate-400";
  const word = verdict === "ok" ? "Checked" : verdict === "warn" ? "Look closer" : "No evidence yet";
  return (
    <section className="grid gap-4 border-t border-navy-800 py-8 sm:grid-cols-[3rem_1fr]">
      <p className="font-display text-3xl text-gold-400 tabular-nums" aria-hidden>
        {n}
      </p>
      <div>
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="font-display text-2xl font-semibold text-white">{title}</h2>
          <span className={`rounded px-2 py-0.5 text-xs font-medium ${badge}`}>{word}</span>
        </div>
        <div className="mt-3 max-w-3xl text-slate-300">{children}</div>
      </div>
    </section>
  );
}

function ttlDays(v: LiveVault, latest: number | null): number | null {
  if (v.liveUntil === null || latest === null) return null;
  return Math.floor(((v.liveUntil - latest) * LEDGER_SECS) / 86_400);
}

async function Body() {
  await connection(); // live chain reads on every request
  const d = await readVerify();
  const ev = d.evidence;
  const reverts = ev?.agent.filter((a) => a.status === "reverted") ?? [];
  const safes = ev?.agent.filter((a) => a.status === "success") ?? [];
  const pays = ev?.keeper.filter((k) => k.action === "pay") ?? [];
  const beats = ev?.keeper.filter((k) => k.action === "rebalance") ?? [];
  const current = new Set(d.vaults.map((v) => v.vault));
  const ladderOk = d.vaults.length > 0 && d.vaults.every((v) => v.liquid !== null && v.required !== null && v.liquid >= v.required);
  const ttl = d.vaults.map((v) => ttlDays(v, d.latestLedger));
  const ttlOk = ttl.length > 0 && ttl.every((x) => x !== null && x >= 5);
  const now = d.readAt;

  return (
    <>
      <Claim n={1} title="The rent reserve is in the contract right now" verdict={ladderOk ? "ok" : "warn"}>
        <p>
          The vault keeps enough USDC liquid for every rent due within its horizon, priced from the oracle with a safety
          haircut. Every function that lowers liquid USDC ends with that check (<code>assert_ladder</code>); the only
          exception is <code>pay()</code>, which spends the reserve it was held for. Read live from testnet:
        </p>
        <ul className="mt-3 space-y-2">
          {d.vaults.map((v) => (
            <li key={v.vault} className="rounded-lg bg-navy-900 px-4 py-3 text-sm">
              <span className="text-white">{v.label}</span> <Addr id={v.vault} />
              {v.horizonDays !== null && <span className="text-slate-400">, horizon {v.horizonDays} days</span>}
              <span className="block tabular-nums text-slate-300">
                {v.liquid !== null && v.required !== null ? (
                  <>
                    liquid {formatUsdc(v.liquid)} ≥ required {formatUsdc(v.required)}{" "}
                    <span className={v.liquid >= v.required ? "text-green-300" : "text-amber-300"}>
                      {v.liquid >= v.required ? "✓" : "short: the tenant has been asked to top up"}
                    </span>
                    {v.breaker && <span className="ml-2 text-amber-300">circuit breaker on</span>}
                  </>
                ) : (
                  <span className="text-amber-300">could not read: {v.error ?? "required_reserve reverted"}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-slate-400">
          Source: the contract&apos;s own <code>liquid()</code> and <code>required_reserve()</code> views, simulated on each
          page load.
        </p>
      </Claim>

      <Claim n={2} title="The AI agent cannot break that rule" verdict={reverts.length > 0 ? "ok" : "none"}>
        <p>
          The agent may only propose how much to put into yield. A &ldquo;greedy&rdquo; proposal that would leave the
          reserve short was approved and sent anyway, on purpose: the contract refused it. Failed transactions stay on the
          ledger, so open them:
        </p>
        {reverts.length > 0 ? (
          <ul className="mt-3 space-y-1 text-sm">
            {reverts.map((a) => (
              <li key={a.hash}>
                <Tx hash={a.hash} /> <span className="text-slate-400">{day(a.ts)}</span>{" "}
                <span className="text-amber-200">reverted: {a.errorName ?? "contract error"}</span>{" "}
                {!current.has(a.vault) && <span className="text-slate-500">(earlier deployment)</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-400">No reverted agent transaction recorded yet.</p>
        )}
        {safes.length > 0 && (
          <p className="mt-3 text-sm">
            Safe proposals went through: {safes.slice(0, 3).map((a, i) => (
              <span key={a.hash}>
                {i > 0 && ", "}
                <Tx hash={a.hash} />
              </span>
            ))}
            .
          </p>
        )}
        <p className="mt-2 text-sm text-slate-400">
          Numbers in a proposal come from the engine; the language model only explains them.
        </p>
      </Claim>

      <Claim n={3} title="Rent pays itself, on time" verdict={pays.length > 0 ? "ok" : "none"}>
        <p>
          A keeper calls <code>pay()</code> when a rent is due. It cannot choose where the money goes: the contract only
          pays the landlord registered on the obligation. Recent payments:
        </p>
        {pays.length > 0 ? (
          <ul className="mt-3 space-y-1 text-sm">
            {pays.map((k) => {
              const receipt = k.vault !== null && d.known.includes(k.vault) && now - Date.parse(k.ts) < RECEIPT_WINDOW_MS;
              return (
                <li key={k.hash}>
                  <Tx hash={k.hash} /> <span className="text-slate-400">{day(k.ts)}</span>{" "}
                  {receipt && (
                    <Link href={`/receipt/${k.hash}`} className="text-gold-300 underline underline-offset-2">
                      receipt
                    </Link>
                  )}
                  {k.vault && !d.known.includes(k.vault) && <span className="text-slate-500">(earlier deployment)</span>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-400">No keeper payment recorded yet.</p>
        )}
      </Claim>

      <Claim n={4} title="The contracts stay alive" verdict={ttlOk ? "ok" : d.latestLedger === null ? "none" : "warn"}>
        <p>
          Soroban archives contract data whose time to live runs out. The keeper sends a daily heartbeat{" "}
          <code>rebalance()</code>; whenever fewer than 7 days remain, the contract extends its instance and code to 30
          days.
        </p>
        <ul className="mt-3 space-y-1 text-sm">
          {d.vaults.map((v, i) => (
            <li key={v.vault}>
              {v.label}:{" "}
              {ttl[i] !== null ? (
                <span className="tabular-nums">
                  live until ledger {v.liveUntil}, about {ttl[i]} days from now
                </span>
              ) : (
                <span className="text-slate-400">TTL not readable right now</span>
              )}
            </li>
          ))}
        </ul>
        {beats.length > 0 && (
          <p className="mt-3 text-sm">
            Latest heartbeats: {beats.slice(0, 3).map((k, i) => (
              <span key={k.hash}>
                {i > 0 && ", "}
                <Tx hash={k.hash} /> <span className="text-slate-400">{day(k.ts)}</span>
              </span>
            ))}
          </p>
        )}
      </Claim>

      <Claim
        n={5}
        title="Every function was run on the deployed contracts"
        verdict={ev?.smoke ? (ev.smoke.passed === ev.smoke.total ? "ok" : "warn") : "none"}
      >
        {ev?.smoke ? (
          <p>
            <code>pnpm smoke</code> on {day(ev.smoke.ts)}: {ev.smoke.passed} of {ev.smoke.total} steps passed, covering{" "}
            {ev.smoke.functions} contract functions (views, writes that restore what they change, and expected errors
            checked by simulation) against vault <Addr id={ev.smoke.vault} />, in {ev.smoke.secs} s.
          </p>
        ) : (
          <p className="text-slate-400">No smoke run recorded yet.</p>
        )}
        <p className="mt-2 text-sm text-slate-400">
          Unit and property tests run locally: <code>cargo test</code> for the contracts, <code>pnpm -r test</code> for the
          engine, scripts and web.
        </p>
      </Claim>

      <section className="border-t border-navy-800 py-8">
        <h2 className="font-display text-2xl font-semibold text-white">Contracts on testnet</h2>
        <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          {d.contracts.map((c) => (
            <li key={c.id} className="flex justify-between gap-3 rounded-lg bg-navy-900 px-4 py-2.5">
              <span className={c.mock ? "text-amber-200" : "text-slate-200"}>{c.label}</span>
              <Addr id={c.id} />
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-slate-500">
          Transaction lists come from deployments/evidence.json, collected from the keeper and agent logs by{" "}
          <code>pnpm evidence</code>
          {ev ? ` on ${day(ev.generatedAt)}` : ""}. Live figures are read from the chain on each visit.
        </p>
      </section>
    </>
  );
}

export default function VerifyPage() {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-12">
      <header className="pb-8">
        <h1 className="font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">Don&apos;t trust us. Check the chain.</h1>
        <p className="mt-4 max-w-2xl text-lg text-slate-300">
          Five claims Rentstar makes, and the on-chain evidence for each. Every hash opens on stellar.expert.
        </p>
      </header>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-navy-900" aria-busy="true" aria-label="Reading the chain" />}>
        <Body />
      </Suspense>
    </main>
  );
}
