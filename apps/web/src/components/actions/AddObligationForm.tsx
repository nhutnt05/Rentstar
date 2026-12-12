"use client";
// "Add obligation" (docs/04 /app/obligations): payee, currency, amount, first due, monthly × N,
// indexation (TR), memo. Live preview with the engine (toUsdc, requiredReserve) at the price the
// vault uses. add_obligation has no ladder check, so the preview says if a top-up will be needed.
import { useState } from "react";
import { AmountUsdc } from "@/components/Amount";
import { Card } from "@/components/dashboard/Card";
import type { OracleRowJson, StateJson } from "@/lib/api";
import { toEngineState } from "@/lib/engineState";
import { formatDate, formatDateTime, formatFx } from "@/lib/format";
import { checkForm, LOCAL_DECIMALS, MAX_COUNT, preview, unixToDate, type FormInput } from "./obligationForm";
import { TxResult } from "./TxResult";
import { useTx } from "./useOwnerVault";
import type { Client as Vault } from "rentstar-vault";

const input =
  "w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-white placeholder:text-slate-500 focus:border-gold-400 focus:outline-none";

export function AddObligationForm({
  s,
  oracle,
  canSign,
  writer,
  onDone,
}: {
  s: StateJson;
  oracle: OracleRowJson[] | null;
  canSign: boolean;
  writer: () => Vault;
  onDone: () => void;
}) {
  const now = BigInt(s.now);
  const [f, setF] = useState<FormInput>(() => ({
    payee: "",
    currency: "CLP",
    amount: "",
    firstDue: unixToDate(now + 10n * 86_400n),
    schedule: "monthly",
    count: "6",
    indexation: "",
    memo: "",
  }));
  const [touched, setTouched] = useState(false);
  const { st, run } = useTx<number>("addObligation", onDone);
  const set = <K extends keyof FormInput>(k: K, v: FormInput[K]) => setF((x) => ({ ...x, [k]: v }));

  const checked = checkForm(f, { vault: s.vault, now });
  const row = oracle?.find((r) => r.currency === f.currency) ?? null;
  const pv =
    checked.ok && row
      ? preview(checked.args, toEngineState(s), { price: BigInt(row.price), decimals: row.decimals, timestamp: BigInt(row.timestamp) })
      : null;
  const err = (k: keyof FormInput) => (touched || f[k] !== "") && !checked.ok ? checked.errors[k] : undefined;
  const dec = LOCAL_DECIMALS[f.currency] ?? 0;
  const currencies = oracle?.map((r) => r.currency) ?? Object.keys(LOCAL_DECIMALS);

  return (
    <Card title="Add obligation">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (checked.ok) void run(() => writer().add_obligation(checked.args));
        }}
        noValidate
      >
        <Field label="Payee (landlord or escrow address)" id="payee" error={err("payee")} className="sm:col-span-2">
          <input id="payee" className={`${input} font-mono`} placeholder="G… or C…" value={f.payee} onChange={(e) => set("payee", e.target.value)} />
        </Field>

        <Field label="Currency" id="currency" error={err("currency")}>
          <select id="currency" className={input} value={f.currency} onChange={(e) => set("currency", e.target.value)}>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>

        <Field label={`Amount per payment (${f.currency}${dec === 0 ? ", whole units" : ""})`} id="amount" error={err("amount")}>
          <input id="amount" inputMode="decimal" className={`${input} tabular-nums`} placeholder={dec === 0 ? "45000" : "25000.00"} value={f.amount} onChange={(e) => set("amount", e.target.value)} />
        </Field>

        <Field label="First due date (UTC)" id="firstDue" error={err("firstDue")} hint={`Vault clock: ${formatDateTime(now)}${s.demoMode ? " (demo time offset included)" : ""}`}>
          <input id="firstDue" type="date" min={unixToDate(now)} className={input} value={f.firstDue} onChange={(e) => set("firstDue", e.target.value)} />
        </Field>

        <Field label="Schedule" id="count" error={err("count")} hint={f.schedule === "monthly" ? "Monthly = every 30 days (the contract uses a fixed interval)." : undefined}>
          <div className="flex gap-2">
            <select aria-label="Schedule" className={input} value={f.schedule} onChange={(e) => set("schedule", e.target.value as FormInput["schedule"])}>
              <option value="monthly">Monthly ×</option>
              <option value="once">One-time</option>
            </select>
            {f.schedule === "monthly" && (
              <input id="count" type="number" min={1} max={MAX_COUNT} className={`${input} w-24 tabular-nums`} value={f.count} onChange={(e) => set("count", e.target.value)} aria-label="Number of payments" />
            )}
          </div>
        </Field>

        <Field label="Yearly indexation % (optional, TR)" id="indexation" error={err("indexation")}>
          <input id="indexation" inputMode="decimal" className={`${input} tabular-nums`} placeholder="0" value={f.indexation} onChange={(e) => set("indexation", e.target.value)} />
        </Field>

        <Field label="Memo (optional, ≤ 64 bytes)" id="memo" error={err("memo")}>
          <input id="memo" className={input} placeholder="Apt 4B, Santiago" value={f.memo} onChange={(e) => set("memo", e.target.value)} />
        </Field>

        <div className="sm:col-span-2">
          <PreviewBox s={s} row={row} pv={pv} count={checked.ok ? checked.args.count : null} firstDue={checked.ok ? checked.args.first_due : null} />
        </div>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={!canSign || st.status === "pending"}
            className="rounded-full bg-gold-400 px-5 py-2 font-semibold text-navy-950 hover:bg-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {st.status === "pending" ? "Adding…" : "Add obligation"}
          </button>
        </div>
      </form>
      <div className="mt-4">
        <TxResult st={st} success={(id) => <>Obligation #{id} added.</>} />
      </div>
    </Card>
  );
}

function Field({
  label,
  id,
  error,
  hint,
  className = "",
  children,
}: {
  label: string;
  id: string;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="text-sm text-slate-300">
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {error ? (
        <p className="mt-1 text-xs text-amber-200" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

function PreviewBox({
  s,
  row,
  pv,
  count,
  firstDue,
}: {
  s: StateJson;
  row: OracleRowJson | null;
  pv: ReturnType<typeof preview> | null;
  count: number | null;
  firstDue: bigint | null;
}) {
  if (!row) return <p className="text-sm text-slate-400">Loading the price the vault uses…</p>;
  return (
    <div className="rounded-xl border border-navy-700 bg-navy-950/50 p-4 text-sm">
      <p className="text-slate-400">
        Preview at {formatFx(row.price, row.decimals, row.currency)} ({row.source}). Engine math, same rounding as the
        contract (up, in favour of the landlord).
      </p>
      {!pv ? (
        <p className="mt-2 text-slate-300">Fill in the form to see the USDC amounts.</p>
      ) : (
        <>
          <dl className="mt-3 grid gap-3 sm:grid-cols-3">
            <div>
              <dt className="text-slate-400">Each payment today</dt>
              <dd className="text-lg font-semibold text-white">
                <AmountUsdc value={pv.firstUsdc} rounding="ceil" />
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Held in reserve (+{s.policy.haircutBps / 100}% haircut)</dt>
              <dd className="text-lg font-semibold text-white">
                <AmountUsdc value={pv.firstReserve} rounding="ceil" />
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">All {count} payment{count === 1 ? "" : "s"} today</dt>
              <dd className="text-lg font-semibold text-white">
                <AmountUsdc value={pv.totalUsdc} rounding="ceil" />
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-slate-300">
            Required reserve: <AmountUsdc value={pv.requiredBefore} rounding="ceil" /> →{" "}
            <b className="text-white">
              <AmountUsdc value={pv.requiredAfter} rounding="ceil" />
            </b>{" "}
            · liquid <AmountUsdc value={pv.liquid} />
          </p>
          {pv.shortfall > 0n ? (
            <p className="mt-2 rounded-lg bg-risk/10 px-3 py-2 text-amber-100">
              <span aria-hidden>⚠ </span>After adding, the vault is short by <AmountUsdc value={pv.shortfall} rounding="ceil" />
              {firstDue !== null ? ` for payments due by ${formatDate(BigInt(s.now) + BigInt(s.policy.horizonSecs))}` : ""}. The
              contract allows it (rent can be planned ahead); the keeper recalls from yield, otherwise deposit the
              difference.
            </p>
          ) : (
            <p className="mt-2 rounded-lg bg-covered/10 px-3 py-2 text-green-200">
              <span aria-hidden>✓ </span>Still covered after adding.
            </p>
          )}
        </>
      )}
    </div>
  );
}
