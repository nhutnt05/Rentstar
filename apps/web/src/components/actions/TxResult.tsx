import type { ReactNode } from "react";
import { Banner } from "@/components/AppChrome";
import { TxLink } from "@/components/TxLink";
import type { TxState } from "./useOwnerVault";

/** Outcome line under an action form: pending, success with explorer link, or the explained error. */
export function TxResult<T>({ st, success }: { st: TxState<T>; success: (r: T) => ReactNode }) {
  if (st.status === "idle") return null;
  if (st.status === "pending") {
    return (
      <Banner tone="slate">
        <span className="animate-pulse">Simulating, waiting for your wallet signature, then for the ledger…</span>
      </Banner>
    );
  }
  if (st.status === "ok") {
    return (
      <Banner tone="green">
        <span aria-hidden>✓ </span>
        {success(st.tx.result)} {st.tx.hash && <TxLink hash={st.tx.hash} label="View transaction" />}
      </Banner>
    );
  }
  const e = st.error;
  if (e.rejected) return <Banner tone="slate">{e.message}</Banner>;
  return (
    <Banner tone="red">
      {e.contractError ? (
        <>
          <b>
            <span aria-hidden>✋ </span>Blocked by contract: {e.contractError} (#{e.code})
          </b>
          <br />
          {e.message}
          {e.simulated && " Nothing was sent: the contract refused during simulation, so no fee was charged."}
        </>
      ) : (
        <>
          {e.message}
          {e.simulated && " Nothing was sent (refused during simulation, no fee)."}
        </>
      )}
    </Banner>
  );
}
