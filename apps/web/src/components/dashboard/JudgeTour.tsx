"use client";
// Judge tour (docs/10 §4): a guided 90-second demo on the demo vault. Each step is one sentence and
// one action; actions use the same DEMO_MODE routes as the demo panel (relayer / keeper keys,
// testnet only, never the visitor's wallet). The dashboard stays visible underneath.
import Link from "next/link";
import { useState } from "react";
import { TxLink } from "@/components/TxLink";
import { inverseBps } from "@/lib/sandbox";

interface DemoResult {
  ok?: boolean;
  message?: string;
  error?: string;
  txs?: { label: string; hash: string }[];
}

interface Step {
  title: string;
  body: string;
  /** Section to bring into view (element id on the dashboard). */
  focus: string;
  action?: { label: string; url: string; body?: unknown };
}

const SHOCK_BPS = 1200;

const STEPS: Step[] = [
  {
    title: "A real vault on Stellar testnet",
    body: "This tenant pays 45,000 CLP a month from USDC. Runway says how many months are covered; the reserve is what the contract keeps liquid.",
    focus: "tour-summary",
  },
  {
    title: "The peso jumps 12%",
    body: "Rent now costs more USDC. The engine and the contract both raise the reserve, and the ladder shows which payments are still covered.",
    focus: "tour-ladder",
    action: { label: "Shock CLP +12%", url: "/api/demo/shock", body: { currency: "CLP", bps: SHOCK_BPS } },
  },
  {
    title: "The tenant tries to take it all back",
    body: "Withdraw everything, rent included? The contract refuses: withdraw() ends with the ladder check, so only money above the reserve can leave. We simulate the owner's call on testnet; nothing is signed.",
    focus: "tour-summary",
    action: { label: "Try to withdraw everything", url: "/api/demo/ladder" },
  },
  {
    title: "Fast-forward to the due date",
    body: "Move the vault clock into the 3-day pay window of the next payment.",
    focus: "tour-ladder",
    action: { label: "Jump to next due", url: "/api/demo/time", body: { to: "next-due" } },
  },
  {
    title: "The keeper pays the rent",
    body: "Anyone can trigger pay(); the contract only sends to the registered landlord or escrow, at the oracle price. Watch the PAID stamp.",
    focus: "tour-ladder",
    action: { label: "Run the keeper", url: "/api/demo/keeper" },
  },
  {
    title: "A receipt anyone can check",
    body: "Every payment has a public receipt read from the chain: amount in pesos and USDC, due date, on time or late. Then run the same flow on a vault of your own: “Try it yourself” at the top of the dashboard.",
    focus: "tour-activity",
  },
];

/** autoStart: open at step 1 on mount (the landing page's "Try the demo" links to /app?readonly&tour). */
export function JudgeTour({ onDone, autoStart = false }: { onDone: () => void; autoStart?: boolean }) {
  const [open, setOpen] = useState(autoStart);
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Record<number, { ok: boolean; message: string; txs: { label: string; hash: string }[] }>>({});
  const [payHash, setPayHash] = useState<string | null>(null);
  // Shocks this tour applied to the shared mock oracle: undone when the tour closes (docs/10 §7),
  // so the next visitor and every sandbox vault see the real Reflector price again.
  const [shocks, setShocks] = useState(0);

  const close = () => {
    setOpen(false);
    const n = shocks;
    setShocks(0);
    if (n === 0) return;
    void (async () => {
      for (let k = 0; k < n; k++) {
        await fetch("/api/demo/shock", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ currency: "CLP", bps: inverseBps(SHOCK_BPS) }),
        }).catch(() => undefined);
      }
      onDone();
    })();
  };

  const step = STEPS[i];
  const go = (n: number) => {
    setI(n);
    document.getElementById(STEPS[n].focus)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  async function act() {
    if (!step.action) return;
    setBusy(true);
    try {
      const res = await fetch(step.action.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: step.action.body === undefined ? undefined : JSON.stringify(step.action.body),
      });
      const j = (await res.json().catch(() => ({}))) as DemoResult;
      const r = res.ok
        ? { ok: j.ok ?? true, message: j.message ?? "Done.", txs: j.txs ?? [] }
        : { ok: false, message: j.error ?? `HTTP ${res.status}`, txs: [] };
      setResult((m) => ({ ...m, [i]: r }));
      const pay = r.txs.find((t) => t.label.startsWith("pay"));
      if (pay) setPayHash(pay.hash);
      if (r.ok && step.action.url === "/api/demo/shock") setShocks((n) => n + 1);
      onDone();
    } catch (e) {
      setResult((m) => ({ ...m, [i]: { ok: false, message: String(e), txs: [] } }));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => {
          setOpen(true);
          go(0);
        }}
        className="rounded-full bg-gold-400 px-4 py-1.5 text-sm font-semibold text-navy-950 hover:bg-gold-300"
      >
        Take the 90-second tour
      </button>
    );
  }

  const r = result[i];
  const done = !step.action || Boolean(r?.ok);
  return (
    <div
      role="dialog"
      aria-label="Guided demo"
      className="fixed right-4 bottom-4 z-40 w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-gold-400/40 bg-navy-900 p-5 shadow-2xl"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-400">
          Step {i + 1} of {STEPS.length}
        </p>
        <button onClick={close} className="text-sm text-slate-400 hover:text-white" aria-label="Close the tour">
          Close
        </button>
      </div>
      <div className="mt-2 flex gap-1" aria-hidden>
        {STEPS.map((_, n) => (
          <span key={n} className={`h-1 flex-1 rounded-full ${n <= i ? "bg-gold-400" : "bg-navy-700"}`} />
        ))}
      </div>
      <h2 className="mt-4 font-display text-xl font-semibold text-white">{step.title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-300">{step.body}</p>

      {step.action && (
        <button
          onClick={() => void act()}
          disabled={busy}
          className="mt-4 rounded-full border border-gold-400 px-4 py-2 text-sm font-semibold text-gold-300 hover:bg-gold-400/10 disabled:opacity-50"
        >
          {busy ? "Waiting for the ledger…" : r?.ok ? `${step.action.label} again` : step.action.label}
        </button>
      )}
      {r && (
        <p role="status" className={`mt-3 text-sm ${r.ok ? "text-green-200" : "text-red-200"}`}>
          {r.ok ? "✓ " : "✕ "}
          {r.message}{" "}
          {r.txs.map((t) => (
            <span key={t.hash} className="mr-2 whitespace-nowrap">
              <TxLink hash={t.hash} label={t.label} />
            </span>
          ))}
        </p>
      )}
      {i === STEPS.length - 1 && (
        <p className="mt-4">
          {payHash ? (
            <Link href={`/receipt/${payHash}`} className="rounded-full bg-gold-400 px-4 py-2 text-sm font-semibold text-navy-950 hover:bg-gold-300">
              Open the receipt
            </Link>
          ) : (
            <span className="text-sm text-slate-400">Each PAID line in the activity feed below opens its receipt.</span>
          )}
        </p>
      )}

      <div className="mt-5 flex justify-between">
        <button onClick={() => go(Math.max(0, i - 1))} disabled={i === 0 || busy} className="text-sm text-slate-300 hover:text-white disabled:opacity-40">
          Back
        </button>
        {i < STEPS.length - 1 ? (
          <button
            onClick={() => go(i + 1)}
            disabled={busy}
            className="rounded-full bg-gold-400 px-4 py-1.5 text-sm font-semibold text-navy-950 hover:bg-gold-300 disabled:opacity-50"
          >
            {done ? "Next step" : "Skip"}
          </button>
        ) : (
          <button onClick={close} className="text-sm font-semibold text-gold-300 hover:text-gold-400">
            {shocks > 0 ? "Finish (restores the peso price)" : "Finish"}
          </button>
        )}
      </div>
    </div>
  );
}
