"use client";
// Deposit / withdraw USDC (docs/04 /app/deposit). Withdraw max = liquid − required; asking for more
// shows why (the ladder) and lets the owner try anyway: the contract refuses in simulation, no fee.
import { useState } from "react";
import { AmountUsdc } from "@/components/Amount";
import { Card } from "@/components/dashboard/Card";
import type { LadderRowJson, ObligationJson, StateJson } from "@/lib/api";
import { formatDate, formatLocal, formatUsdc, parseDecimal, USDC_DECIMALS } from "@/lib/format";
import { useUrlParam } from "@/lib/readonly";
import { TxResult } from "./TxResult";
import { useTx } from "./useOwnerVault";
import type { Client as Vault } from "rentstar-vault";

const input =
  "w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-white tabular-nums placeholder:text-slate-500 focus:border-gold-400 focus:outline-none";
const primary =
  "rounded-full bg-gold-400 px-5 py-2 font-semibold text-navy-950 hover:bg-gold-300 disabled:cursor-not-allowed disabled:opacity-50";
const danger =
  "rounded-full border border-short/60 px-5 py-2 font-semibold text-red-200 hover:bg-short/10 disabled:cursor-not-allowed disabled:opacity-50";

interface Props {
  s: StateJson;
  canSign: boolean;
  writer: () => Vault;
  onDone: () => void;
}

/** Amount field in USDC with an optional Max button; returns stroops or null. */
function UsdcField({
  id,
  label,
  value,
  onChange,
  max,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: bigint | null;
}) {
  const parsed = value ? parseDecimal(value, USDC_DECIMALS) : null;
  return (
    <div>
      <label htmlFor={id} className="text-sm text-slate-300">
        {label}
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={input}
          aria-invalid={value !== "" && parsed === null}
        />
        {max != null && max > 0n && (
          <button
            type="button"
            onClick={() => onChange(formatUsdc(max, { digits: 7, rounding: "floor", unit: false }).replace(/,/g, ""))}
            className="rounded-lg border border-navy-700 px-3 text-sm text-gold-300 hover:bg-navy-800"
          >
            Max
          </button>
        )}
      </div>
      {value !== "" && parsed === null && (
        <p className="mt-1 text-xs text-amber-200">Enter a USDC amount with at most 7 decimals.</p>
      )}
    </div>
  );
}

export function DepositCard({ s, canSign, writer, onDone }: Props) {
  // Prefill from ?amount= (TopUpRequired banner); typing replaces it. Ignored if not a valid amount.
  const param = useUrlParam("amount");
  const prefill = param !== null && parseDecimal(param, USDC_DECIMALS) !== null ? param : "";
  const [typed, setValue] = useState<string | null>(null);
  const value = typed ?? prefill;
  const { st, run } = useTx<void>("deposit", onDone);
  const amount = value ? parseDecimal(value, USDC_DECIMALS) : null;
  const wallet = s.ownerUsdc !== null ? BigInt(s.ownerUsdc) : null;
  const tooMuch = amount !== null && wallet !== null && amount > wallet;

  return (
    <Card title="Deposit">
      <p className="mb-4 text-sm text-slate-300">
        USDC moves from your wallet into the vault. It stays yours: only rent to registered payees and withdrawals of
        the surplus can leave.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (amount && amount > 0n) void run(() => writer().deposit({ amount }));
        }}
        className="space-y-3"
      >
        <UsdcField id="deposit" label="Amount (USDC)" value={value} onChange={setValue} max={wallet} />
        <p className="text-xs text-slate-400">
          Wallet balance: {wallet !== null ? <AmountUsdc value={wallet} rounding="floor" /> : "unknown"}
        </p>
        {tooMuch && <p className="text-xs text-amber-200">⚠ More than the wallet holds: the USDC transfer will fail.</p>}
        <button type="submit" disabled={!canSign || !amount || st.status === "pending"} className={primary}>
          {st.status === "pending" ? "Depositing…" : "Deposit"}
        </button>
      </form>
      <div className="mt-4">
        <TxResult st={st} success={() => <>Deposited {amount !== null ? formatUsdc(amount) : ""}.</>} />
      </div>
    </Card>
  );
}

/** Max withdrawable now: liquid − required, never negative (what assert_ladder allows). */
export function maxWithdraw(s: StateJson): bigint {
  const m = BigInt(s.liquid) - BigInt(s.required ?? s.requiredEngine);
  return m > 0n ? m : 0n;
}

export function WithdrawCard({ s, canSign, writer, onDone }: Props) {
  const [value, setValue] = useState("");
  const { st, run } = useTx<void>("withdraw", onDone);
  const amount = value ? parseDecimal(value, USDC_DECIMALS) : null;
  const max = maxWithdraw(s);
  const liquid = BigInt(s.liquid);
  const over = amount !== null && amount > max;

  return (
    <Card title="Withdraw">
      <dl className="mb-4 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-slate-400">Liquid</dt>
          <dd className="text-white">
            <AmountUsdc value={liquid} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-400">Must stay</dt>
          <dd className="text-white">
            <AmountUsdc value={s.required ?? s.requiredEngine} rounding="ceil" />
          </dd>
        </div>
        <div>
          <dt className="text-slate-400">Max withdraw</dt>
          <dd className="font-semibold text-white">
            <AmountUsdc value={max} rounding="floor" />
          </dd>
        </div>
      </dl>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (amount && amount > 0n) void run(() => writer().withdraw({ amount }));
        }}
        className="space-y-3"
      >
        <UsdcField id="withdraw" label="Amount (USDC)" value={value} onChange={setValue} max={max} />
        {over && <LadderExplainer s={s} amount={amount} max={max} />}
        <button
          type="submit"
          disabled={!canSign || !amount || st.status === "pending"}
          className={over ? danger : primary}
        >
          {st.status === "pending" ? "Withdrawing…" : over ? "Try anyway (the contract will refuse)" : "Withdraw"}
        </button>
      </form>
      <div className="mt-4">
        <TxResult st={st} success={() => <>Withdrew {amount !== null ? formatUsdc(amount) : ""} to your wallet.</>} />
      </div>
    </Card>
  );
}

/** Why more than `max` cannot leave: the in-window payments (with haircut) + buffer must stay liquid. */
function LadderExplainer({ s, amount, max }: { s: StateJson; amount: bigint; max: bigint }) {
  const liquid = BigInt(s.liquid);
  const rows = s.ladder.filter((r) => r.inHorizon);
  const obligations = new Map(s.obligations.map((o) => [o.id, o]));
  const windowEnd = BigInt(s.now) + BigInt(s.policy.horizonSecs);
  return (
    <div className="rounded-lg border border-risk/30 bg-risk/10 p-3 text-sm text-amber-100">
      <p className="font-semibold">
        <span aria-hidden>⚠ </span>
        {formatUsdc(amount)} is more than the {formatUsdc(max, { rounding: "floor" })} you can withdraw.
      </p>
      {amount > liquid ? (
        <p className="mt-1">
          The vault holds only {formatUsdc(liquid)} liquid; the rest ({formatUsdc(s.deployed)}) is in the yield pool.
        </p>
      ) : null}
      <p className="mt-1">
        The vault keeps enough liquid USDC for every payment due before {formatDate(windowEnd)} (reserve window,{" "}
        {(BigInt(s.policy.horizonSecs) / 86_400n).toString()} days), each with a {s.policy.haircutBps / 100}% FX
        haircut{BigInt(s.policy.buffer) > 0n ? `, plus a ${formatUsdc(s.policy.buffer)} buffer` : ""}:
      </p>
      <ul className="mt-2 space-y-0.5 tabular-nums">
        {rows.length === 0 && <li>No payment is due inside the window.</li>}
        {rows.map((r) => (
          <ReserveLine key={`${r.id}-${r.k}`} r={r} o={obligations.get(r.id)} />
        ))}
        {BigInt(s.policy.buffer) > 0n && <li>Buffer: {formatUsdc(s.policy.buffer)}</li>}
        <li className="border-t border-risk/30 pt-1 font-semibold">
          Must stay: {formatUsdc(s.required ?? s.requiredEngine, { rounding: "ceil" })}
        </li>
      </ul>
      <p className="mt-2">
        The contract checks this on every withdrawal (<code>assert_ladder</code>) and reverts with{" "}
        <b>LadderBreach</b>: rent is never left short.
      </p>
    </div>
  );
}

function ReserveLine({ r, o }: { r: LadderRowJson; o: ObligationJson | undefined }) {
  return (
    <li>
      {formatDate(r.due)}: {o ? formatLocal(r.local, o.local_decimals, o.currency) : r.local} →{" "}
      {formatUsdc(r.reserve, { rounding: "ceil" })}
    </li>
  );
}
