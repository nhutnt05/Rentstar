"use client";
import { AddObligationForm } from "@/components/actions/AddObligationForm";
import { ObligationList } from "@/components/actions/ObligationList";
import { OwnerPage } from "@/components/actions/OwnerPage";
import { useApi, type OracleRowJson } from "@/lib/api";
import { useReadOnlyParam } from "@/lib/readonly";
import { useWallet } from "@/lib/wallet";

export default function ObligationsPage() {
  const w = useWallet();
  const readOnly = useReadOnlyParam();
  const oracle = useApi<{ rows: OracleRowJson[] }>("/api/oracle", { enabled: Boolean(w.address) || readOnly, refreshMs: 60_000 });
  return (
    <OwnerPage title="Obligations" what="manage your rent">
      {({ s, canSign, writer, state }) => (
        <div className="space-y-5">
          <ObligationList obligations={s.obligations} />
          <AddObligationForm s={s} oracle={oracle.data?.rows ?? null} canSign={canSign} writer={writer} onDone={state.reload} />
        </div>
      )}
    </OwnerPage>
  );
}
