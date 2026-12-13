"use client";
import { useCallback, useState } from "react";
import { useApi, type StateJson } from "@/lib/api";
import { passkeyWriter, runTx, TxError, vaultWriter, type Action, type TxOk } from "@/lib/tx";
import { useWallet } from "@/lib/wallet";

/** Wallet + /api/state + whether this wallet may sign owner actions on the vault. */
export function useOwnerVault(readOnly = false) {
  const w = useWallet();
  const state = useApi<StateJson>("/api/state", { enabled: Boolean(w.address) || readOnly });
  const s = state.data;
  const isOwner = Boolean(s && w.address === s.owner);
  const canSign = isOwner && !w.wrongNetwork && (w.passkey !== null || w.kit !== null);
  const writer = useCallback(() => {
    if (s && w.passkey) return passkeyWriter(s.vault, w.passkey.relayer);
    if (!s || !w.address || !w.kit) throw new TxError("Connect the owner's wallet first.");
    return vaultWriter(s.vault, w.address, w.kit);
  }, [s, w.address, w.kit, w.passkey]);
  return { w, state, s, isOwner, canSign, writer };
}

export type TxState<T> =
  | { status: "idle" }
  | { status: "pending" }
  | { status: "ok"; tx: TxOk<T> }
  | { status: "error"; error: TxError };

/** One owner action: runs the tx, tracks pending / ok (hash) / error (explained). */
export function useTx<T>(action: Action, onDone?: () => void) {
  const submit = useWallet().passkey?.submit;
  const [st, setSt] = useState<TxState<T>>({ status: "idle" });
  const run = useCallback(
    async (build: Parameters<typeof runTx<T>>[1]) => {
      setSt({ status: "pending" });
      try {
        const tx = await runTx<T>(action, build, submit);
        setSt({ status: "ok", tx });
        onDone?.();
        return tx;
      } catch (e) {
        setSt({ status: "error", error: e instanceof TxError ? e : new TxError(String(e)) });
        return null;
      }
    },
    [action, onDone, submit],
  );
  const reset = useCallback(() => setSt({ status: "idle" }), []);
  return { st, run, reset };
}
