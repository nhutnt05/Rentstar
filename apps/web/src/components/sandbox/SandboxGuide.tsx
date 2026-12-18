"use client";
// "Try it yourself" (docs/10 §7): a checklist that takes a visitor from sign-in to a real rent
// payment with a public receipt, on their OWN vault (never the shared demo vault). Owner steps are
// signed by the visitor (passkey: fees sponsored; Freighter: own XLM). Demo clock and keeper steps
// use the DEMO_MODE routes with `vault` = the visitor's sandbox vault (keeper key, testnet only).
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { UNAUDITED } from "@/components/PasskeyPanel";
import { AddressLink, TxLink } from "@/components/TxLink";
import { Card } from "@/components/dashboard/Card";
import { TxResult } from "@/components/actions/TxResult";
import { useTx } from "@/components/actions/useOwnerVault";
import type { EventRow } from "@/lib/activity";
import type { StateJson } from "@/lib/api";
import { formatUsdc } from "@/lib/format";
import { LOCALE } from "@/lib/i18n";
import { useLang } from "@/lib/lang";
import { DEMO_TOPUP } from "@/lib/passkeyConfig";
import { CIRCLE_FAUCET, demoRentArgs, depositAmount, nextStep, sandboxSteps, USDC_ISSUER, type StepKey } from "@/lib/sandbox";
import { addUsdcTrustline, passkeyWriter, vaultWriter } from "@/lib/tx";
import { switchVault } from "@/lib/vaultParam";
import { useWallet } from "@/lib/wallet";

interface DemoResult {
  ok?: boolean;
  message?: string;
  error?: string;
  txs?: { label: string; hash: string }[];
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

const primary =
  "rounded-full bg-gold-400 px-4 py-1.5 text-sm font-semibold text-navy-950 hover:bg-gold-300 disabled:cursor-not-allowed disabled:opacity-50";
const secondary =
  "rounded-full border border-gold-400/60 px-4 py-1.5 text-sm font-semibold text-gold-300 hover:bg-gold-400/10 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * `s` / `events` are the dashboard's vault and its events: the checklist reads progress from them
 * only when that vault is the visitor's own sandbox vault.
 */
export function SandboxGuide({ s, events, onDone }: { s: StateJson | null; events: EventRow[]; onDone: () => void }) {
  const w = useWallet();
  const { lang, t } = useLang();
  const usdc = (v: bigint) => formatUsdc(v, { locale: LOCALE[lang] });
  const title = (k: StepKey) => t(`sb.t.${k}`);
  const sb = w.sandbox;
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string; txs: { label: string; hash: string }[] } | null>(null);
  const [hidden, setHidden] = useState(false);

  const freighter = Boolean(w.address) && !w.passkey;
  const myVault = sb?.vault ?? null;
  const onMine = s !== null && myVault !== null && s.vault === myVault;
  const paid = onMine ? events.filter((e) => e.name === "Paid") : [];
  const steps = sandboxSteps({
    address: w.address,
    freighter,
    accountExists: sb?.exists ?? false,
    usdc: sb?.usdc != null ? BigInt(sb.usdc) : null,
    funded: sb?.funded ?? null,
    myVault,
    vault: onMine ? { totalAssets: BigInt(s.totalAssets), obligations: s.obligations.length, demoOperator: s.demoOperator } : null,
    keeper: sb?.keeper ?? null,
    paid,
  });
  const current = nextStep(steps);
  const lastPaid = paid.at(-1) ?? null;

  const refresh = async () => {
    await w.refreshSandbox();
    onDone();
  };
  const after = () => void refresh();
  const deposit = useTx<void>("deposit", after);
  const rent = useTx<number>("addObligation", after);
  const clock = useTx<void>("setDemoOperator", after);

  const writer = () => {
    if (!myVault) throw new Error("Create your vault first.");
    if (w.passkey) return passkeyWriter(myVault, w.passkey.relayer);
    if (!w.address || !w.kit) throw new Error("Connect your wallet first.");
    return vaultWriter(myVault, w.address, w.kit);
  };

  async function step(key: string, f: () => Promise<{ text: string; txs?: { label: string; hash: string }[]; ok?: boolean } | void>) {
    setBusy(key);
    setNote(null);
    try {
      const r = await f();
      if (r) setNote({ ok: r.ok ?? true, text: r.text, txs: r.txs ?? [] });
      await refresh();
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message, txs: [] });
    } finally {
      setBusy(null);
    }
  }
  const demo = (key: string, url: string, body: unknown) =>
    step(key, async () => {
      const j = await post<DemoResult>(url, body);
      return { ok: j.ok ?? true, text: j.message ?? t("sb.n.done"), txs: j.txs ?? [] };
    });

  if (hidden) {
    return (
      <button className="self-start text-sm text-gold-300 hover:text-gold-400" onClick={() => setHidden(false)}>
        {t("sb.show")}
      </button>
    );
  }

  const openMine = myVault && !onMine && (
    <button className={primary} onClick={() => switchVault(myVault)}>
      {t("sb.openMine")}
    </button>
  );
  const usdcText = sb?.usdc != null ? formatUsdc(BigInt(sb.usdc), { unit: false, locale: LOCALE[lang] }) : null;

  function action(key: StepKey): ReactNode {
    const dis = busy !== null;
    switch (key) {
      case "signin":
        return (
          <div className="flex flex-wrap items-center gap-2">
            <button className={primary} disabled={w.busy} onClick={() => void w.connectPasskey("create")}>
              {w.busy ? t("sb.b.passkeyWait") : t("sb.b.passkeyCreate")}
            </button>
            <button className={secondary} disabled={w.busy} onClick={() => void w.connectPasskey("signin")}>
              {t("sb.b.passkeyHave")}
            </button>
            <button className={secondary} disabled={!w.ready} onClick={() => void w.connect()}>
              {t("sb.b.freighter")}
            </button>
            <span className="rounded bg-risk/15 px-2 py-0.5 text-xs text-amber-200">{t("sb.b.passkeyBadge", { note: UNAUDITED })}</span>
          </div>
        );
      case "xlm":
        return (
          <button className={primary} disabled={dis} onClick={() => void step("xlm", async () => {
            const r = await post<{ created: boolean }>("/api/sandbox/xlm", { account: w.address });
            return { text: r.created ? t("sb.n.xlmNew") : t("sb.n.xlmOld") };
          })}>
            {busy === "xlm" ? t("sb.b.xlmBusy") : t("sb.b.xlm")}
          </button>
        );
      case "trustline":
        return (
          <button className={primary} disabled={dis || !w.kit || w.wrongNetwork} onClick={() => void step("trustline", async () => {
            const r = await addUsdcTrustline(w.address!, w.kit!, USDC_ISSUER);
            return { text: t("sb.n.trust"), txs: [{ label: "trustline", hash: r.hash }] };
          })}>
            {busy === "trustline" ? t("sb.b.trustBusy") : t("sb.b.trust")}
          </button>
        );
      case "vault":
        return (
          <button className={primary} disabled={dis} onClick={() => void step("vault", async () => {
            const r = await post<{ vault: string }>("/api/passkey/vault", { owner: w.address });
            switchVault(r.vault);
          })}>
            {busy === "vault" ? t("sb.b.vaultBusy") : t("sb.b.vault")}
          </button>
        );
      case "usdc": {
        const offer = sb?.faucet != null ? BigInt(sb.faucet) : DEMO_TOPUP;
        const circle = (
          <a className="text-sm text-gold-300 underline hover:text-gold-400" href={CIRCLE_FAUCET} target="_blank" rel="noreferrer">
            {offer > 0n ? t("sb.circleOr") : t("sb.circle")}
          </a>
        );
        if (offer === 0n) {
          return (
            <div className="rounded-lg bg-risk/10 px-3 py-2 text-sm text-amber-100">
              <p>{t("sb.empty")}</p>
              {freighter ? (
                <p className="mt-1">{t("sb.emptyFreighter")} {circle}</p>
              ) : (
                <p className="mt-1">
                  {t("sb.emptyPasskey1")} <AddressLink address={w.address!} /> {t("sb.emptyPasskey2")} {circle}.{" "}
                  <button className="text-gold-300 underline hover:text-gold-400" onClick={() => void refresh()}>
                    {t("sb.checkAgain")}
                  </button>
                </p>
              )}
            </div>
          );
        }
        return (
          <div className="flex flex-wrap items-center gap-2">
            <button className={primary} disabled={dis} onClick={() => void step("usdc", async () => {
              const r = await post<{ hash: string; amount: string }>("/api/passkey/fund", { owner: w.address });
              return { text: t("sb.n.usdc", { amount: usdc(BigInt(r.amount)) }), txs: [{ label: "top-up", hash: r.hash }] };
            })}>
              {busy === "usdc" ? t("sb.b.usdcBusy") : t("sb.b.usdc", { amount: usdc(offer) })}
            </button>
            {freighter && circle}
          </div>
        );
      }
      case "deposit": {
        if (!onMine) return openMine;
        const amount = depositAmount(sb?.usdc != null ? BigInt(sb.usdc) : null);
        return (
          <div>
            <button className={primary} disabled={deposit.st.status === "pending" || amount <= 0n} onClick={() => void deposit.run(() => writer().deposit({ amount }))}>
              {deposit.st.status === "pending" ? t("sb.b.confirm") : t("sb.b.deposit", { amount: usdc(amount) })}
            </button>
            <div className="mt-2"><TxResult st={deposit.st} success={() => <>{t("sb.n.deposited")}</>} /></div>
          </div>
        );
      }
      case "rent": {
        if (!onMine) return openMine;
        const landlord = s.demoLandlord;
        return (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={primary}
                disabled={!landlord || rent.st.status === "pending"}
                onClick={() => landlord && void rent.run(() => writer().add_obligation(demoRentArgs(BigInt(s.now), landlord)))}
              >
                {rent.st.status === "pending" ? t("sb.b.confirm") : t("sb.b.rent")}
              </button>
              <Link className="text-sm text-gold-300 underline hover:text-gold-400" href="/app/obligations">
                {t("sb.rentOwn")}
              </Link>
            </div>
            <div className="mt-2"><TxResult st={rent.st} success={(id) => <>{t("sb.n.rent", { id })}</>} /></div>
          </div>
        );
      }
      case "clock":
        if (!onMine) return openMine;
        return (
          <div>
            <button
              className={primary}
              disabled={!sb || clock.st.status === "pending"}
              onClick={() => sb && void clock.run(() => writer().set_demo_operator({ operator: sb.keeper }))}
            >
              {clock.st.status === "pending" ? t("sb.b.confirm") : t("sb.b.clock")}
            </button>
            <div className="mt-2"><TxResult st={clock.st} success={() => <>{t("sb.n.clock")}</>} /></div>
          </div>
        );
      case "pay":
        if (!onMine) return openMine;
        return (
          <div className="flex flex-wrap items-center gap-2">
            <button className={primary} disabled={dis} onClick={() => void demo("jump", "/api/demo/time", { to: "next-due", vault: myVault })}>
              {busy === "jump" ? t("sb.b.jumpBusy") : t("sb.b.jump")}
            </button>
            <button className={primary} disabled={dis} onClick={() => void demo("keeper", "/api/demo/keeper", { vault: myVault })}>
              {busy === "keeper" ? t("sb.b.keeperBusy") : t("sb.b.keeper")}
            </button>
          </div>
        );
      default:
        return null;
    }
  }

  const HELP: Record<StepKey, ReactNode> = {
    signin: t("sb.h.signin"),
    xlm: t("sb.h.xlm"),
    trustline: t("sb.h.trustline"),
    vault: t("sb.h.vault"),
    usdc: (
      <>
        {t("sb.h.usdc")}
        {usdcText !== null && <> {t("sb.h.usdcHold", { amount: usdcText })}</>}
      </>
    ),
    deposit: t("sb.h.deposit"),
    rent: t("sb.h.rent"),
    clock: t("sb.h.clock"),
    pay: t("sb.h.pay"),
    receipt: t("sb.h.receipt"),
  };

  const doneCount = steps.filter((x) => x.done).length;
  return (
    <Card
      title={t("sb.title")}
      aside={
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400">{t("sb.progress", { done: doneCount, n: steps.length })}</span>
          <span className="rounded-md bg-navy-700 px-2 py-0.5 text-xs font-medium text-slate-200">{t("sb.testnet")}</span>
          <button className="text-xs text-slate-400 hover:text-slate-200" onClick={() => setHidden(true)}>
            {t("sb.hide")}
          </button>
        </div>
      }
    >
      <p className="-mt-2 mb-4 text-sm text-slate-300">
        {t("sb.intro")} {onMine ? t("sb.onMine") : t("sb.onDemo")}
      </p>
      {current === null ? (
        <div className="rounded-xl border border-covered/30 bg-covered/10 px-4 py-3 text-sm text-green-200">
          <span aria-hidden>✓ </span>{t("sb.doneMsg")}{" "}
          {lastPaid && (
            <Link href={`/receipt/${lastPaid.txHash}`} className="ml-1 inline-block rounded-full bg-gold-400 px-3 py-1 font-semibold text-navy-950 hover:bg-gold-300">
              {t("sb.openReceipt")}
            </Link>
          )}{" "}
          {lastPaid && w.sandbox?.vault && (
            <Link href={`/record/${w.sandbox.vault}`} className="ml-1 inline-block text-gold-300 underline hover:text-gold-400">
              {t("sb.openRecord")}
            </Link>
          )}{" "}
          {t("sb.keepGoing")}
        </div>
      ) : (
        <>
          {/* Stepper: every step on one wrapping row; only the current step opens below it. */}
          <ol className="flex flex-wrap items-center gap-x-1 gap-y-2" aria-label={t("sb.stepsLabel")}>
            {steps.map((st, n) => {
              const isCurrent = st.key === current;
              return (
                <li key={st.key} aria-current={isCurrent ? "step" : undefined} className="flex items-center gap-1">
                  {n > 0 && <span aria-hidden className={`h-px w-3 sm:w-5 ${st.done || isCurrent ? "bg-gold-400/60" : "bg-navy-700"}`} />}
                  <span
                    title={title(st.key)}
                    className={`flex items-center gap-1.5 rounded-full py-1 pr-2.5 pl-1 text-xs font-medium ${
                      isCurrent ? "bg-gold-400/15 text-white ring-1 ring-gold-400/50" : st.done ? "text-slate-300" : "text-slate-500"
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                        st.done ? "bg-covered/25 text-green-200" : isCurrent ? "bg-gold-400 text-navy-950" : "bg-navy-800 text-slate-400"
                      }`}
                    >
                      {st.done ? "✓" : n + 1}
                    </span>
                    <span className={isCurrent ? "" : "hidden md:inline"}>{title(st.key)}</span>
                    {st.done && <span className="sr-only"> {t("sb.doneSr")}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
          {current && (
            <div className="mt-4 rounded-xl border border-gold-400/30 bg-gold-400/5 px-4 py-3">
              <p className="font-display text-lg text-white">
                {t("sb.step", { n: steps.findIndex((x) => x.key === current) + 1, title: title(current) })}
              </p>
              <p className="mt-1 max-w-3xl text-sm text-slate-300">{HELP[current]}</p>
              <div className="mt-3">{action(current)}</div>
            </div>
          )}
        </>
      )}
      {w.wrongNetwork && <p className="mt-3 text-sm text-amber-200">{t("sb.wrongNet")}</p>}
      {w.error && <p className="mt-3 text-sm text-amber-200">{w.error}</p>}
      {note && (
        <p role="status" className={`mt-3 rounded-lg px-3 py-2 text-sm ${note.ok ? "bg-covered/10 text-green-200" : "bg-short/10 text-red-200"}`}>
          <span aria-hidden>{note.ok ? "✓ " : "✕ "}</span>
          {note.text}{" "}
          {note.txs.map((x) => (
            <span key={x.hash} className="mr-2 whitespace-nowrap">
              <TxLink hash={x.hash} label={x.label} />
            </span>
          ))}
        </p>
      )}
    </Card>
  );
}
