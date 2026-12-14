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
import { DEMO_TOPUP } from "@/lib/passkeyConfig";
import { CIRCLE_FAUCET, demoRentArgs, depositAmount, nextStep, sandboxSteps, USDC_ISSUER, type StepKey } from "@/lib/sandbox";
import { addUsdcTrustline, passkeyWriter, vaultWriter } from "@/lib/tx";
import { switchVault } from "@/lib/vaultParam";
import { useWallet } from "@/lib/wallet";

const TITLES: Record<StepKey, string> = {
  signin: "Sign in",
  xlm: "Get test XLM for fees",
  trustline: "Add the USDC trustline",
  vault: "Create your vault",
  usdc: "Get test USDC",
  deposit: "Deposit into your vault",
  rent: "Add a rent",
  clock: "Turn on the demo clock",
  pay: "Fast-forward and pay",
  receipt: "Open your receipt",
};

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
      return { ok: j.ok ?? true, text: j.message ?? "Done.", txs: j.txs ?? [] };
    });

  if (hidden) {
    return (
      <button className="self-start text-sm text-gold-300 hover:text-gold-400" onClick={() => setHidden(false)}>
        Show “Try it yourself”
      </button>
    );
  }

  const openMine = myVault && !onMine && (
    <button className={primary} onClick={() => switchVault(myVault)}>
      Open your vault
    </button>
  );
  const usdcText = sb?.usdc != null ? formatUsdc(BigInt(sb.usdc)) : null;

  function action(key: StepKey): ReactNode {
    const dis = busy !== null;
    switch (key) {
      case "signin":
        return (
          <div className="flex flex-wrap items-center gap-2">
            <button className={primary} disabled={w.busy} onClick={() => void w.connectPasskey("create")}>
              {w.busy ? "Waiting for passkey…" : "Create a passkey account"}
            </button>
            <button className={secondary} disabled={w.busy} onClick={() => void w.connectPasskey("signin")}>
              I have a passkey
            </button>
            <button className={secondary} disabled={!w.ready} onClick={() => void w.connect()}>
              Freighter wallet
            </button>
            <span className="rounded bg-risk/15 px-2 py-0.5 text-xs text-amber-200">Passkey: {UNAUDITED}</span>
          </div>
        );
      case "xlm":
        return (
          <button className={primary} disabled={dis} onClick={() => void step("xlm", async () => {
            const r = await post<{ created: boolean }>("/api/sandbox/xlm", { account: w.address });
            return { text: r.created ? "Friendbot funded your account with test XLM." : "Your account already exists." };
          })}>
            {busy === "xlm" ? "Asking Friendbot…" : "Get test XLM"}
          </button>
        );
      case "trustline":
        return (
          <button className={primary} disabled={dis || !w.kit || w.wrongNetwork} onClick={() => void step("trustline", async () => {
            const r = await addUsdcTrustline(w.address!, w.kit!, USDC_ISSUER);
            return { text: "USDC trustline added.", txs: [{ label: "trustline", hash: r.hash }] };
          })}>
            {busy === "trustline" ? "Confirm in Freighter…" : "Add USDC trustline"}
          </button>
        );
      case "vault":
        return (
          <button className={primary} disabled={dis} onClick={() => void step("vault", async () => {
            const r = await post<{ vault: string }>("/api/passkey/vault", { owner: w.address });
            switchVault(r.vault);
          })}>
            {busy === "vault" ? "Deploying your vault (~20 s)…" : "Create my vault"}
          </button>
        );
      case "usdc": {
        const offer = sb?.faucet != null ? BigInt(sb.faucet) : DEMO_TOPUP;
        const circle = (
          <a className="text-sm text-gold-300 underline hover:text-gold-400" href={CIRCLE_FAUCET} target="_blank" rel="noreferrer">
            {offer > 0n ? "or " : ""}20 USDC from Circle&apos;s faucet (Stellar testnet)
          </a>
        );
        if (offer === 0n) {
          return (
            <div className="rounded-lg bg-risk/10 px-3 py-2 text-sm text-amber-100">
              <p>The Rentstar test-USDC faucet is empty right now (it refills from the rent visitors pay).</p>
              {freighter ? (
                <p className="mt-1">Get test USDC here instead, then come back: {circle}</p>
              ) : (
                <p className="mt-1">
                  Send any amount of testnet USDC to your account <AddressLink address={w.address!} /> from another wallet, or
                  sign in with Freighter and use {circle}.{" "}
                  <button className="text-gold-300 underline hover:text-gold-400" onClick={() => void refresh()}>
                    Check again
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
              return { text: `${formatUsdc(BigInt(r.amount))} test USDC sent to your account.`, txs: [{ label: "top-up", hash: r.hash }] };
            })}>
              {busy === "usdc" ? "Sending…" : `Get ${formatUsdc(offer)} test USDC`}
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
              {deposit.st.status === "pending" ? "Confirm…" : `Deposit ${formatUsdc(amount)} USDC`}
            </button>
            <div className="mt-2"><TxResult st={deposit.st} success={() => <>Deposited.</>} /></div>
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
                {rent.st.status === "pending" ? "Confirm…" : "Add the demo rent"}
              </button>
              <Link className="text-sm text-gold-300 underline hover:text-gold-400" href="/app/obligations">
                or write your own
              </Link>
            </div>
            <div className="mt-2"><TxResult st={rent.st} success={(id) => <>Rent #{id} added.</>} /></div>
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
              {clock.st.status === "pending" ? "Confirm…" : "Allow the demo clock"}
            </button>
            <div className="mt-2"><TxResult st={clock.st} success={() => <>Demo clock on.</>} /></div>
          </div>
        );
      case "pay":
        if (!onMine) return openMine;
        return (
          <div className="flex flex-wrap items-center gap-2">
            <button className={primary} disabled={dis} onClick={() => void demo("jump", "/api/demo/time", { to: "next-due", vault: myVault })}>
              {busy === "jump" ? "Moving the clock…" : "1. Jump to the due date"}
            </button>
            <button className={primary} disabled={dis} onClick={() => void demo("keeper", "/api/demo/keeper", { vault: myVault })}>
              {busy === "keeper" ? "Keeper running…" : "2. Run the keeper"}
            </button>
          </div>
        );
      default:
        return null;
    }
  }

  const HELP: Record<StepKey, ReactNode> = {
    signin: "A passkey account needs no extension and no XLM: Rentstar pays the fees. Freighter works too.",
    xlm: "Your new Freighter account needs a little test XLM for fees (Friendbot, testnet).",
    trustline: "Your account must accept USDC before it can hold it. One signature in Freighter.",
    vault: "Rentstar deploys your own vault contract on testnet: same code as the demo vault, with you as the owner.",
    usdc: (
      <>
        Real testnet USDC (Circle) from the Rentstar demo faucet, once per account.
        {usdcText !== null && <> You hold {usdcText} USDC.</>}
      </>
    ),
    deposit: "Move USDC into the vault. From now on only rent and your own withdrawals can take it out.",
    rent: "1,500 CLP a month × 3 to the demo landlord, first due in 4 days. The vault converts it to USDC at the oracle price on the day.",
    clock: "You sign once so the Rentstar keeper can move only this vault's demo clock. It cannot move funds.",
    pay: "Move the vault clock into the 3-day pay window, then the keeper calls pay(): the contract sends USDC to the landlord.",
    receipt: "Every payment has a public receipt read from the chain.",
  };

  const doneCount = steps.filter((x) => x.done).length;
  return (
    <Card
      title="Try it yourself"
      aside={
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400">{doneCount} of {steps.length} done</span>
          <span className="rounded-md bg-navy-700 px-2 py-0.5 text-xs font-medium text-slate-200">Testnet only</span>
          <button className="text-xs text-slate-400 hover:text-slate-200" onClick={() => setHidden(true)}>
            Hide
          </button>
        </div>
      }
    >
      <p className="-mt-2 mb-4 text-sm text-slate-300">
        Your own vault, about two minutes, no real money.{" "}
        {onMine ? "Everything below is your vault." : "Below is the shared demo vault, read-only; it stays untouched."}
      </p>
      {current === null ? (
        <div className="rounded-xl border border-covered/30 bg-covered/10 px-4 py-3 text-sm text-green-200">
          <span aria-hidden>✓ </span>Your vault paid rent on its own.{" "}
          {lastPaid && (
            <Link href={`/receipt/${lastPaid.txHash}`} className="ml-1 inline-block rounded-full bg-gold-400 px-3 py-1 font-semibold text-navy-950 hover:bg-gold-300">
              Open your receipt
            </Link>
          )}{" "}
          Keep going: jump again for the next month, shock the peso on the demo vault, or withdraw your surplus.
        </div>
      ) : (
        <>
          {/* Stepper: every step on one wrapping row; only the current step opens below it. */}
          <ol className="flex flex-wrap items-center gap-x-1 gap-y-2" aria-label="Steps">
            {steps.map((st, n) => {
              const isCurrent = st.key === current;
              return (
                <li key={st.key} aria-current={isCurrent ? "step" : undefined} className="flex items-center gap-1">
                  {n > 0 && <span aria-hidden className={`h-px w-3 sm:w-5 ${st.done || isCurrent ? "bg-gold-400/60" : "bg-navy-700"}`} />}
                  <span
                    title={TITLES[st.key]}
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
                    <span className={isCurrent ? "" : "hidden md:inline"}>{TITLES[st.key]}</span>
                    {st.done && <span className="sr-only"> (done)</span>}
                  </span>
                </li>
              );
            })}
          </ol>
          {current && (
            <div className="mt-4 rounded-xl border border-gold-400/30 bg-gold-400/5 px-4 py-3">
              <p className="font-display text-lg text-white">
                Step {steps.findIndex((x) => x.key === current) + 1}: {TITLES[current]}
              </p>
              <p className="mt-1 max-w-3xl text-sm text-slate-300">{HELP[current]}</p>
              <div className="mt-3">{action(current)}</div>
            </div>
          )}
        </>
      )}
      {w.wrongNetwork && <p className="mt-3 text-sm text-amber-200">Switch Freighter to Testnet to continue.</p>}
      {w.error && <p className="mt-3 text-sm text-amber-200">{w.error}</p>}
      {note && (
        <p role="status" className={`mt-3 rounded-lg px-3 py-2 text-sm ${note.ok ? "bg-covered/10 text-green-200" : "bg-short/10 text-red-200"}`}>
          <span aria-hidden>{note.ok ? "✓ " : "✕ "}</span>
          {note.text}{" "}
          {note.txs.map((t) => (
            <span key={t.hash} className="mr-2 whitespace-nowrap">
              <TxLink hash={t.hash} label={t.label} />
            </span>
          ))}
        </p>
      )}
    </Card>
  );
}
