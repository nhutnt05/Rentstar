// Pure validation + preview for the "Add obligation" form (tested). Limits mirror
// contracts/vault/src/types.rs; the contract re-checks everything (InvalidObligation).
import { StrKey } from "@stellar/stellar-sdk";
import { applyBpsUp, contractYears, occurrences, requiredReserve, toUsdc, type Obligation, type PriceInfo, type State } from "@rentstar/engine";
import { parseDecimal } from "@/lib/format";

export const DAY = 86_400n;
/** "Monthly" = every 30 days: the contract has a fixed interval, not calendar months (same as the seed). */
export const MONTH_SECS = 30n * DAY;
export const MAX_COUNT = 36;
export const MAX_AMOUNT_LOCAL = 10_000_000_000_000n;
export const MAX_MEMO_BYTES = 64;
export const MAX_INDEXATION_BPS = 10_000;
/** ISO 4217 minor units. */
export const LOCAL_DECIMALS: Record<string, number> = { CLP: 0, TRY: 2, ARS: 2 };

export interface FormInput {
  payee: string;
  currency: string;
  amount: string;
  /** yyyy-mm-dd from <input type="date">, read as 00:00 UTC. */
  firstDue: string;
  schedule: "monthly" | "once";
  count: string;
  /** Yearly indexation in percent, e.g. "31.13" (TR mode); "" = 0. */
  indexation: string;
  memo: string;
}

export interface AddArgs {
  payee: string;
  currency: string;
  amount_local: bigint;
  local_decimals: number;
  first_due: bigint;
  interval_secs: bigint;
  count: number;
  indexation_bps: number;
  memo: string;
}

export type Checked = { ok: true; args: AddArgs } | { ok: false; errors: Partial<Record<keyof FormInput, string>> };

/** yyyy-mm-dd -> unix seconds at 00:00 UTC; null if invalid. */
export function dateToUnix(d: string): bigint | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const ms = Date.parse(`${d}T00:00:00Z`);
  return Number.isNaN(ms) ? null : BigInt(ms / 1000);
}

/** Unix seconds -> yyyy-mm-dd (UTC). */
export const unixToDate = (secs: bigint): string => new Date(Number(secs) * 1000).toISOString().slice(0, 10);

export function checkForm(f: FormInput, ctx: { vault: string; now: bigint }): Checked {
  const errors: Partial<Record<keyof FormInput, string>> = {};
  const payee = f.payee.trim();
  if (!StrKey.isValidEd25519PublicKey(payee) && !StrKey.isValidContract(payee)) errors.payee = "A Stellar address (G… or C…).";
  else if (payee === ctx.vault) errors.payee = "The payee cannot be the vault itself.";

  const dec = LOCAL_DECIMALS[f.currency];
  if (dec === undefined) errors.currency = "Choose CLP, TRY or ARS.";
  const amount = dec === undefined ? null : parseDecimal(f.amount, dec);
  if (amount === null || amount <= 0n) errors.amount = dec === 0 ? "A whole amount > 0 (CLP has no decimals)." : "An amount > 0 with at most 2 decimals.";
  else if (amount > MAX_AMOUNT_LOCAL) errors.amount = "Amount too large.";

  const due = dateToUnix(f.firstDue);
  if (due === null) errors.firstDue = "Pick a date.";
  else if (due < ctx.now) errors.firstDue = `Must not be before the vault's today (${unixToDate(ctx.now)}).`;

  const count = f.schedule === "once" ? 1 : Number(f.count);
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) errors.count = `1 to ${MAX_COUNT} payments.`;

  const idx = f.indexation.trim() === "" ? 0n : parseDecimal(f.indexation, 2);
  if (idx === null || idx > BigInt(MAX_INDEXATION_BPS)) errors.indexation = "0 to 100%, at most 2 decimals.";

  if (new TextEncoder().encode(f.memo).length > MAX_MEMO_BYTES) errors.memo = `At most ${MAX_MEMO_BYTES} bytes.`;

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    args: {
      payee,
      currency: f.currency,
      amount_local: amount!,
      local_decimals: dec!,
      first_due: due!,
      interval_secs: f.schedule === "once" ? 0n : MONTH_SECS,
      count,
      indexation_bps: Number(idx),
      memo: f.memo,
    },
  };
}

export interface Preview {
  /** USDC pay() would send for the first payment at today's rate (ceil). */
  firstUsdc: bigint;
  /** Same with the haircut: what the reserve holds while it is inside the window. */
  firstReserve: bigint;
  /** Σ USDC over all payments at today's rate (indexation applied per contract year). */
  totalUsdc: bigint;
  requiredBefore: bigint;
  requiredAfter: bigint;
  liquid: bigint;
  /** max(0, requiredAfter − liquid): USDC to deposit (or recall) to stay covered. */
  shortfall: bigint;
  /** First payment in contract year 2 (indexed once), null if none or no indexation. */
  firstIndexed: { k: number; due: bigint; usdc: bigint } | null;
}

/** Türkiye legal rent-increase cap for Dec 2026: 12-month CPI average (docs/00 §1). */
export const TR_CAP_PERCENT = "31.13";

/** Engine preview of the new obligation against the vault state (same integer math as the contract). */
export function preview(args: AddArgs, state: State, price: PriceInfo): Preview {
  const o: Obligation = {
    id: -1,
    currency: args.currency,
    amountLocal: args.amount_local,
    localDecimals: args.local_decimals,
    firstDue: args.first_due,
    intervalSecs: args.interval_secs,
    count: args.count,
    paidCount: 0,
    indexationBps: args.indexation_bps,
    createdAt: state.now,
    status: "Active",
  };
  const firstUsdc = toUsdc(args.amount_local, args.local_decimals, price.price, price.decimals);
  const all = occurrences(o, 0n, args.first_due + args.interval_secs * BigInt(args.count), price);
  const totalUsdc = all.reduce((a, x) => a + x.usdc, 0n);
  const later = args.indexation_bps > 0 ? all.find((x) => contractYears(o, x.due) === 1) : undefined;
  const after: State = { ...state, obligations: [...state.obligations, o], prices: { ...state.prices, [args.currency]: price } };
  const requiredBefore = requiredReserve(state);
  const requiredAfter = requiredReserve(after);
  const shortfall = requiredAfter > state.liquid ? requiredAfter - state.liquid : 0n;
  return {
    firstUsdc,
    firstReserve: applyBpsUp(firstUsdc, state.policy.haircutBps),
    totalUsdc,
    requiredBefore,
    requiredAfter,
    liquid: state.liquid,
    shortfall,
    firstIndexed: later ? { k: later.k, due: later.due, usdc: later.usdc } : null,
  };
}
