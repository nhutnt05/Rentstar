"use client";
// Passkey sign-in (smart-account-kit, DEMO, UNAUDITED) as the alternative to Freighter, and the
// setup card for a fresh passkey account: create its vault, get demo USDC (docs/04, docs/09 §4).
import { useState } from "react";
import { Banner } from "@/components/AppChrome";
import { AddressLink, TxLink } from "@/components/TxLink";
import { formatUsdc } from "@/lib/format";
import { useLang } from "@/lib/lang";
import { DEMO_TOPUP } from "@/lib/passkeyConfig";
import { currentVault, switchVault } from "@/lib/vaultParam";
import { useWallet } from "@/lib/wallet";

export const UNAUDITED = "demo, unaudited";

/** "Create passkey account" / "Sign in with passkey": no browser extension needed. */
export function PasskeyConnect({ compact = false }: { compact?: boolean }) {
  const w = useWallet();
  const { t } = useLang();
  const btn = compact
    ? "rounded-full border border-gold-400/60 px-3 py-1.5 text-sm text-gold-300 hover:bg-navy-800 disabled:opacity-50"
    : "rounded-full border border-gold-400/60 px-5 py-2.5 font-semibold text-gold-300 hover:bg-navy-800 disabled:opacity-50";
  return (
    <div className={compact ? "flex items-center gap-2" : "mt-4 flex flex-wrap items-center justify-center gap-3"}>
      <button className={btn} disabled={w.busy} onClick={() => void w.connectPasskey("signin")}>
        {w.busy ? t("sb.b.passkeyWait") : t("sb.b.passkeyHave")}
      </button>
      {!compact && (
        <button className={btn} disabled={w.busy} onClick={() => void w.connectPasskey("create")}>
          {t("sb.b.passkeyCreate")}
        </button>
      )}
      <span className="rounded bg-risk/15 px-2 py-0.5 text-xs text-amber-200" title="smart-account-kit: unaudited integration software">
        {UNAUDITED}
      </span>
    </div>
  );
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

/** Shown on owner pages while a passkey account is connected: vault + demo USDC steps. */
export function PasskeySetup() {
  const w = useWallet();
  const [busy, setBusy] = useState<"vault" | "fund" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const p = w.passkey;
  if (!p) return null;
  const run = (k: "vault" | "fund", f: () => Promise<unknown>) => async () => {
    setBusy(k);
    setErr(null);
    try {
      await f();
      await w.refreshPasskey();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const createVault = run("vault", async () => {
    const r = await post<{ vault: string }>("/api/passkey/vault", { owner: p.contractId });
    switchVault(r.vault);
  });
  const fund = run("fund", () => post("/api/passkey/fund", { owner: p.contractId }));
  const onOwnVault = p.vault !== null && currentVault() === p.vault;
  const step = "rounded-full bg-gold-400 px-4 py-1.5 text-sm font-semibold text-navy-950 hover:bg-gold-300 disabled:opacity-50";
  return (
    <Banner tone="slate">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span>
          Passkey account <AddressLink address={p.contractId} />{" "}
          <span className="rounded bg-risk/15 px-2 py-0.5 text-xs text-amber-200">{UNAUDITED}</span>
        </span>
        {p.vault === null ? (
          <button className={step} disabled={busy !== null} onClick={() => void createVault()}>
            {busy === "vault" ? "Creating vault…" : "1 · Create my vault"}
          </button>
        ) : (
          !onOwnVault && (
            <button className={step} onClick={() => switchVault(p.vault!)}>
              Open my vault →
            </button>
          )
        )}
        {p.vault !== null &&
          (p.funded ? (
            <span className="text-xs text-slate-400">
              Demo USDC received: <TxLink hash={p.funded} />
            </span>
          ) : (
            <button className={step} disabled={busy !== null} onClick={() => void fund()}>
              {busy === "fund" ? "Sending…" : `2 · Get ${formatUsdc(DEMO_TOPUP)} test USDC`}
            </button>
          ))}
      </div>
      <p className="mt-2 text-xs text-slate-400">
        Fees are paid by the Rentstar relayer (testnet). Deposit, withdraw and add obligation are signed with your
        passkey. Escrow (Trustless Work) and agent-proposal approval still need Freighter.
      </p>
      {err && <p className="mt-1 text-xs text-amber-200">{err}</p>}
    </Banner>
  );
}
