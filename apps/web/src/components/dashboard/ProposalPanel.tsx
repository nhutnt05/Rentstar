"use client";
// Agent panel (docs/04 §/app item 7): proposals safe / conservative / greedy from GET /api/proposals,
// each with its explanation; Approve = the owner signs an approval message (SEP-53) in the wallet and
// the server submits agent_execute with the agent key; Reject = hidden locally, nothing is sent.
// Greedy → the vault reverts it: red banner "Blocked by contract ✋" + error + failed tx on the explorer.
import { useState } from "react";
import { Banner } from "@/components/AppChrome";
import { TxLink } from "@/components/TxLink";
import { useApi, type Big } from "@/lib/api";
import { approvalMessage } from "@/lib/agent/approval";
import type { Lang } from "@/lib/agent/explain";
import { formatBps, formatUsdc } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { Card, SkeletonCard } from "./Card";

interface ProposalJson {
  id: string;
  kind: "safe" | "conservative" | "greedy";
  params: { horizonSecs: Big; haircutBps: number; deployAdapter: string | null; deployAmount: Big; recallAdapter: string | null; recallAmount: Big };
  before: { liquid: Big; deployed: Big; required: Big; runwayDays: number };
  after: { liquid: Big; deployed: Big; required: Big; runwayDays: number };
  expectedRevert: boolean;
  revertReason: string | null;
  noop: boolean;
  explanation: { title: string; explanation: string; risks: string[]; source: "llm" | "template"; model?: string; note?: string };
}

interface ProposalsJson {
  vault: string;
  owner: string;
  agent: string | null;
  llm: { provider: string; model: string | null; enabled: boolean };
  proposals: ProposalJson[];
}

type ApproveResult =
  | { status: "success"; hash: string }
  | { status: "reverted"; code: number | null; errorName: string | null; error: string; hash: string | null; onChain: boolean; note?: string };

type Step = { s: "idle" } | { s: "signing" } | { s: "submitting" } | { s: "error"; msg: string } | { s: "rejected" };
type Kind = ProposalJson["kind"];

const DAY = 86_400n;
const LANG_LABEL: Record<Lang, string> = { en: "EN", es: "ES", tr: "TR" };
const KIND_LABEL = { safe: "Safe", conservative: "Conservative", greedy: "Greedy · demo" } as const;

/**
 * `version` changes after every dashboard action (deposit, demo control, approval): the proposals are
 * rebuilt from the new vault state (and re-explained). Results are kept per kind, so the outcome of
 * an approval stays on screen when the refreshed proposal gets a new id.
 */
export function ProposalPanel({ readOnly, version, onExecuted }: { readOnly: boolean; version: number; onExecuted: () => void }) {
  const [lang, setLang] = useState<Lang>("en");
  const [results, setResults] = useState<Partial<Record<Kind, ApproveResult>>>({});
  const q = useApi<ProposalsJson>(`/api/proposals?lang=${lang}&v=${version}`, { refreshMs: 0 });
  const data = q.data;
  const w = useWallet();

  const aside = (
    <div className="flex items-center gap-2 text-xs">
      {(Object.keys(LANG_LABEL) as Lang[]).map((l) => (
        <button
          key={l}
          onClick={() => setLang(l)}
          aria-pressed={lang === l}
          className={`rounded px-1.5 py-0.5 ${lang === l ? "bg-navy-700 text-white" : "text-slate-400 hover:text-slate-200"}`}
        >
          {LANG_LABEL[l]}
        </button>
      ))}
      <button onClick={q.reload} disabled={q.loading} className="ml-1 text-gold-300 hover:text-gold-400 disabled:opacity-50">
        {q.loading ? "Thinking…" : "Refresh"}
      </button>
    </div>
  );

  if (!data) {
    return q.error ? <Banner tone="amber">Agent proposals unavailable: {q.error}</Banner> : <SkeletonCard title="Agent proposals" lines={5} />;
  }
  return (
    <Card title="Agent proposals" aside={aside}>
      <p className="mb-1 font-display text-lg text-white">The agent proposes. The contract decides.</p>
      <p className="mb-4 max-w-3xl text-sm text-slate-400">
        Every number comes from the engine.{" "}
        {data.llm.enabled
          ? <>The wording is by an AI ({data.llm.model}) and checked against those numbers; if it invents one, template text is shown instead.</>
          : "The wording is template text (no LLM configured)."}
        {(readOnly || w.address !== data.owner || w.passkey) && (
          <> Approving needs the vault owner&apos;s Freighter wallet{w.passkey ? " (passkeys cannot sign the approval message)" : ""}.</>
        )}
      </p>
      {q.error && <Banner tone="amber">Could not refresh: {q.error}. Showing the last proposals.</Banner>}
      <div className="grid gap-4 lg:grid-cols-3">
        {data.proposals.map((p) => (
          <ProposalCard
            key={p.id}
            p={p}
            vault={data.vault}
            owner={data.owner}
            agentSet={data.agent !== null}
            readOnly={readOnly}
            result={results[p.kind] ?? null}
            onResult={(r) => {
              setResults((x) => ({ ...x, [p.kind]: r }));
              onExecuted();
            }}
          />
        ))}
      </div>
    </Card>
  );
}

function ProposalCard({
  p, vault, owner, agentSet, readOnly, result, onResult,
}: {
  p: ProposalJson; vault: string; owner: string; agentSet: boolean; readOnly: boolean;
  result: ApproveResult | null; onResult: (r: ApproveResult) => void;
}) {
  const w = useWallet();
  const [step, setStep] = useState<Step>({ s: "idle" });
  const [open, setOpen] = useState(false);
  // SEP-53 message signing needs Freighter (a passkey smart account has no ed25519 key).
  const isOwner = w.address !== null && w.address === owner && !w.passkey;
  const busy = step.s === "signing" || step.s === "submitting";
  const e = p.explanation;

  const approve = async () => {
    if (!w.kit || !w.address) return;
    try {
      setStep({ s: "signing" });
      const message = approvalMessage({ vault, proposal: p.id, owner: w.address, issued: new Date().toISOString() });
      const { signedMessage } = await w.kit.signMessage(message, { address: w.address, networkPassphrase: w.networkPassphrase ?? undefined });
      setStep({ s: "submitting" });
      const res = await fetch(`/api/proposals/${encodeURIComponent(p.id)}/approve?vault=${encodeURIComponent(vault)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, signature: signedMessage }),
      });
      const body = (await res.json()) as ApproveResult & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setStep({ s: "idle" });
      onResult(body);
    } catch (err) {
      const msg = (err as { message?: string })?.message ?? String(err);
      setStep({ s: "error", msg: /reject|declin|denied|cancel/i.test(msg) ? "Signature request was rejected in the wallet." : msg });
    }
  };

  if (step.s === "rejected") {
    return (
      <div className="rounded-xl border border-navy-800 p-4 text-sm text-slate-400">
        {KIND_LABEL[p.kind]}: rejected, nothing sent.{" "}
        <button className="text-gold-300 hover:text-gold-400" onClick={() => setStep({ s: "idle" })}>Undo</button>
      </div>
    );
  }

  const deploy = p.params.deployAdapter ? BigInt(p.params.deployAmount) : 0n;
  const recall = p.params.recallAdapter ? BigInt(p.params.recallAmount) : 0n;
  return (
    <article className={`flex flex-col rounded-xl border p-4 ${p.expectedRevert ? "border-short/40" : "border-navy-700"} bg-navy-950/40`}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-navy-700 px-1.5 py-0.5 font-semibold text-slate-100">{KIND_LABEL[p.kind]}</span>
        {p.expectedRevert ? (
          <span className="rounded bg-short/15 px-1.5 py-0.5 text-red-200">✕ Engine: contract will reject ({p.revertReason})</span>
        ) : p.noop ? (
          <span className="rounded bg-navy-800 px-1.5 py-0.5 text-slate-300">No change</span>
        ) : (
          <span className="rounded bg-covered/15 px-1.5 py-0.5 text-green-200">✓ Engine: contract accepts</span>
        )}
      </div>
      <h3 className="font-semibold text-white">{e.title}</h3>

      <p className="mt-1 text-xs text-slate-400 tabular-nums">
        Haircut {formatBps(Number(p.params.haircutBps)).replace("+", "")} · window {(BigInt(p.params.horizonSecs) / DAY).toString()} d
        {recall > 0n ? ` · recall ${formatUsdc(recall)}` : deploy > 0n ? ` · to yield ${formatUsdc(deploy)}` : ""}
      </p>

      {/* before -> after: what the owner actually approves */}
      <dl className="my-3 grid grid-cols-3 gap-2 text-xs tabular-nums">
        <Delta k="Liquid" before={formatUsdc(BigInt(p.before.liquid), { unit: false })} after={formatUsdc(BigInt(p.after.liquid), { unit: false })} bad={p.expectedRevert} />
        <Delta
          k="Required"
          before={formatUsdc(BigInt(p.before.required), { unit: false, rounding: "ceil" })}
          after={formatUsdc(BigInt(p.after.required), { unit: false, rounding: "ceil" })}
        />
        <Delta k="Runway" before={`${p.before.runwayDays} d`} after={`${p.after.runwayDays} d`} />
      </dl>

      <p className={`text-sm leading-relaxed text-slate-300 ${open ? "" : "line-clamp-3"}`}>{e.explanation}</p>
      {open && e.risks.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-slate-400">
          {e.risks.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
      <div className="mt-1 flex items-center justify-between gap-2">
        <button className="text-xs font-medium text-gold-300 hover:text-gold-400" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Show less" : e.risks.length ? `Read more and ${e.risks.length} risk${e.risks.length === 1 ? "" : "s"}` : "Read more"}
        </button>
        <span className="text-[11px] text-slate-500" title={e.note}>
          {e.source === "llm" ? `AI text · ${e.model ?? ""}` : "Template text"}
        </span>
      </div>

      <div className="mt-auto pt-3">
        {result && (
          <div className="mb-3">
            <Outcome r={result} />
          </div>
        )}
        {isOwner && !readOnly && (
          <>
            {step.s === "error" && <p className="mb-2 text-xs text-amber-200">⚠ {step.msg}</p>}
            <div className="flex gap-2">
              <button
                onClick={() => void approve()}
                disabled={busy || p.noop || !agentSet}
                className="rounded-full bg-gold-400 px-4 py-1.5 text-sm font-semibold text-navy-950 hover:bg-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {step.s === "signing" ? "Sign in wallet…" : step.s === "submitting" ? "Agent submitting…" : "Approve"}
              </button>
              <button
                onClick={() => setStep({ s: "rejected" })}
                disabled={busy}
                className="rounded-full border border-navy-600 px-4 py-1.5 text-sm text-slate-300 hover:bg-navy-800 disabled:opacity-50"
              >
                Reject
              </button>
            </div>
            {!agentSet && <p className="mt-2 text-xs text-slate-500">No agent is set on this vault.</p>}
          </>
        )}
      </div>
    </article>
  );
}

function Outcome({ r }: { r: ApproveResult }) {
  if (r.status === "success") {
    return (
      <Banner tone="green">
        ✓ Executed by the agent. <TxLink hash={r.hash} label="View transaction" />
      </Banner>
    );
  }
  return (
    <Banner tone="red">
      <p className="text-base font-semibold">Blocked by contract ✋</p>
      <p className="mt-1">
        The vault reverted <b>{r.errorName ?? "the call"}</b>
        {r.code !== null ? ` (Error(Contract, #${r.code}))` : ""}: nothing moved. The AI can suggest. The contract decides.
      </p>
      {r.hash ? (
        <p className="mt-1">
          {r.onChain ? "Failed transaction" : "Transaction"}: <TxLink hash={r.hash} label="View on explorer" />
        </p>
      ) : (
        <p className="mt-1 text-xs">Rejected in simulation, not submitted{r.note ? ` (${r.note})` : ""}.</p>
      )}
    </Banner>
  );
}

function Delta({ k, before, after, bad = false }: { k: string; before: string; after: string; bad?: boolean }) {
  const same = before === after;
  return (
    <div className="rounded-lg bg-navy-900 px-2.5 py-2">
      <dt className="text-slate-400">{k}</dt>
      <dd className={`mt-0.5 font-medium ${bad ? "text-red-200" : "text-white"}`}>
        {same ? (
          <>
            <span className="block text-[11px] font-normal text-slate-500">unchanged</span>
            {after}
          </>
        ) : (
          <>
            <span className="block text-[11px] font-normal text-slate-500">was {before}</span>
            {after}
          </>
        )}
      </dd>
    </div>
  );
}
