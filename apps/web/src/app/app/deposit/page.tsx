"use client";
import { DepositCard, WithdrawCard } from "@/components/actions/MoneyActions";
import { OwnerPage } from "@/components/actions/OwnerPage";

export default function DepositPage() {
  return (
    <OwnerPage title="Deposit & withdraw" what="deposit or withdraw">
      {({ s, canSign, writer, state }) => (
        <div className="grid gap-5 lg:grid-cols-2">
          <DepositCard s={s} canSign={canSign} writer={writer} onDone={state.reload} />
          <WithdrawCard s={s} canSign={canSign} writer={writer} onDone={state.reload} />
        </div>
      )}
    </OwnerPage>
  );
}
