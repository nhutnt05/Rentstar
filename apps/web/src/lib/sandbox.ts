// Self-serve sandbox (docs/10 §7): pure helpers for the "Try it yourself" checklist (tested).
// A visitor gets their own vault, test USDC, a small demo rent, a demo clock and a real payment with
// a public receipt, without touching the shared demo vault.
import type { AddArgs } from "@/components/actions/obligationForm";
import type { EventRow } from "./activity";

export const DAY = 86_400n;

/** Circle's Stellar testnet USDC issuer (docs/07 #4, quoted from Circle's docs). */
export const USDC_ISSUER = process.env.NEXT_PUBLIC_USDC_ISSUER?.trim() || "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const CIRCLE_FAUCET = "https://faucet.circle.com";

/** Deposit suggested by the checklist: 5 USDC (= the demo top-up), or the whole balance if lower. */
export const SANDBOX_DEPOSIT = 50_000_000n;

/**
 * Demo rent for a sandbox vault: 1,500 CLP (≈ 1.5 USDC) every 30 days × 3, first due in 4 days, to
 * the seeded demo landlord. 4 days > the 3-day pay lead, so "Jump to the due date" really moves the
 * clock. Two payments fall inside the 35-day reserve window: reserve ≈ 3.5 USDC with the 8% haircut
 * (≈ 3.9 after a +12% shock), below the 5 USDC deposit. Testnet run 2026-12-13: 2,000 CLP gave 4.67.
 */
export function demoRentArgs(now: bigint, landlord: string): AddArgs {
  return {
    payee: landlord,
    currency: "CLP",
    amount_local: 1_500n,
    local_decimals: 0,
    first_due: now + 4n * DAY,
    interval_secs: 30n * DAY,
    count: 3,
    indexation_bps: 0,
    memo: "Rentstar sandbox",
  };
}

export type StepKey = "signin" | "xlm" | "trustline" | "vault" | "usdc" | "deposit" | "rent" | "clock" | "pay" | "receipt";

export interface StepInput {
  /** Signed-in address (G… Freighter or C… passkey), or null. */
  address: string | null;
  freighter: boolean;
  /** G-account exists on testnet (Freighter only). */
  accountExists: boolean;
  /** Owner's USDC balance in stroops; null = no trustline / unreadable. */
  usdc: bigint | null;
  /** Demo top-up tx, if received. */
  funded: string | null;
  myVault: string | null;
  /** The dashboard's vault state, when it shows `myVault`. */
  vault: { totalAssets: bigint; obligations: number; demoOperator: string | null } | null;
  keeper: string | null;
  /** Paid events of `myVault`, oldest first. */
  paid: EventRow[];
}

export interface Step {
  key: StepKey;
  done: boolean;
}

/** Checklist in order; Freighter-only steps (test XLM, USDC trustline) are left out for passkeys. */
export function sandboxSteps(i: StepInput): Step[] {
  const v = i.vault;
  const paid = i.paid.length > 0;
  const deposited = paid || (v !== null && v.totalAssets > 0n);
  const steps: Step[] = [
    { key: "signin", done: i.address !== null },
    ...(i.freighter
      ? [
          { key: "xlm" as const, done: i.accountExists },
          { key: "trustline" as const, done: i.usdc !== null },
        ]
      : []),
    { key: "vault", done: i.myVault !== null },
    { key: "usdc", done: i.funded !== null || (i.usdc ?? 0n) > 0n || deposited },
    { key: "deposit", done: deposited },
    { key: "rent", done: paid || (v !== null && v.obligations > 0) },
    { key: "clock", done: v !== null && i.keeper !== null && v.demoOperator === i.keeper },
    { key: "pay", done: paid },
    { key: "receipt", done: paid },
  ];
  // A step only counts once the ones before it are done (e.g. "usdc" before the account exists).
  let ok = true;
  return steps.map((s) => {
    ok = ok && s.done;
    return { ...s, done: ok };
  });
}

/** The first step not done yet, or null when the whole checklist is done. */
export const nextStep = (steps: Step[]): StepKey | null => steps.find((s) => !s.done)?.key ?? null;

/** Amount the checklist deposits: SANDBOX_DEPOSIT, capped by the owner's balance. */
export const depositAmount = (usdc: bigint | null): bigint => (usdc !== null && usdc < SANDBOX_DEPOSIT ? usdc : SANDBOX_DEPOSIT);

/**
 * Shock that undoes a `bps` shock on the mock oracle: (1 + bps)(1 + inverse) ≈ 1, rounded to the
 * nearest bps (the mock floors each scaled price, so the result is within ~0.01% of the original).
 * A relayer push of a fresh Reflector price in between replaces shocked records anyway.
 */
export const inverseBps = (bps: number): number => Math.round((-bps * 10_000) / (10_000 + bps));
