"use client";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/lang";
import { shortAddress, useWallet } from "@/lib/wallet";
import { UNAUDITED } from "./PasskeyPanel";

/** One "Sign in" button; the menu offers Freighter (extension) or a passkey (smart account). */
export function WalletButton() {
  const w = useWallet();
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (w.address) {
    return (
      <div className="flex items-center gap-2">
        <span
          className="flex items-center gap-1.5 rounded-full border border-navy-600 bg-navy-800 px-3 py-1.5 font-mono text-sm"
          title={w.passkey ? `Passkey account (${UNAUDITED}) ${w.address}` : w.address}
        >
          {w.passkey && <span className="font-sans text-xs text-amber-200">Passkey</span>}
          {shortAddress(w.address)}
        </span>
        <button onClick={() => void w.disconnect()} className="text-sm text-gold-300 hover:text-gold-400">
          {t("wb.signout")}
        </button>
      </div>
    );
  }

  const choose = (f: () => Promise<void>) => () => {
    setOpen(false);
    void f();
  };
  const item = "block w-full rounded-lg px-3 py-2.5 text-left hover:bg-navy-800 focus-visible:bg-navy-800";
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={!w.ready || w.busy}
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded-full bg-gold-400 px-4 py-2 text-sm font-semibold text-navy-950 hover:bg-gold-300 disabled:opacity-50"
      >
        {w.busy ? t("sb.b.passkeyWait") : w.ready ? t("wb.signin") : t("wb.loading")}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-2 w-72 rounded-xl border border-navy-700 bg-navy-900 p-1.5 shadow-2xl">
          <button role="menuitem" className={item} onClick={choose(w.connect)}>
            <span className="block text-sm font-semibold text-white">{t("sb.b.freighter")}</span>
            <span className="block text-xs text-slate-400">{t("wb.freighterSub")}</span>
          </button>
          <button role="menuitem" className={item} onClick={choose(() => w.connectPasskey("signin"))}>
            <span className="block text-sm font-semibold text-white">{t("wb.passkey")}</span>
            <span className="block text-xs text-slate-400">{t("wb.passkeySub")}</span>
          </button>
          <button role="menuitem" className={item} onClick={choose(() => w.connectPasskey("create"))}>
            <span className="block text-sm font-semibold text-white">{t("sb.b.passkeyCreate")}</span>
            <span className="block text-xs text-slate-400">{t("wb.createSub")}</span>
          </button>
          <p className="px-3 pt-1 pb-2 text-[11px] text-amber-200/80">{t("wb.note", { note: UNAUDITED })}</p>
        </div>
      )}
    </div>
  );
}

/** Banners for wallet problems: wrong network (TESTNET only) and connection errors. */
export function WalletBanner() {
  const w = useWallet();
  if (w.wrongNetwork) {
    return (
      <div role="alert" className="bg-short/15 px-4 py-2 text-center text-sm text-red-200">
        Wrong network: Rentstar runs on <b>Stellar TESTNET</b>. Switch your wallet to Testnet and come back to this tab.
      </div>
    );
  }
  if (w.error) {
    return (
      <div role="alert" className="bg-risk/15 px-4 py-2 text-center text-sm text-amber-200">
        Wallet: {w.error}
      </div>
    );
  }
  return null;
}
