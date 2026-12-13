// Landing "Try it" calculator (docs/10 §2): what a lease costs in USDC and what the vault keeps
// liquid, computed by the engine for a fresh vault with the seeded policy. Pure, bigint only.
import { DAY, occurrenceUsdc, requiredReserve, toUsdc, type Obligation, type PriceInfo, type State } from "@rentstar/engine";

/** Seeded demo policy (docs/06): 35-day window, 8% FX haircut, no buffer; first payment in 10 days. */
export const CALC_POLICY = { horizonSecs: 35n * DAY, haircutBps: 800, buffer: 0n, maxDeployBps: 9000 } as const;
export const FIRST_DUE_IN = 10n * DAY;
export const MONTH = 30n * DAY;

export interface RentCalc {
  /** One month at today's price, no haircut (ceil). */
  perMonth: bigint;
  /** Kept liquid now: engine requiredReserve (haircut applied). */
  keptLiquid: bigint;
  /** Sum of every payment at today's price. */
  wholeLease: bigint;
}

export function rentCalc(o: { currency: string; amountLocal: bigint; localDecimals: number; months: number; price: PriceInfo; now: bigint }): RentCalc {
  const ob: Obligation = {
    id: 0,
    currency: o.currency,
    amountLocal: o.amountLocal,
    localDecimals: o.localDecimals,
    firstDue: o.now + FIRST_DUE_IN,
    intervalSecs: MONTH,
    count: o.months,
    paidCount: 0,
    indexationBps: 0,
    createdAt: o.now,
  };
  const state: State = { now: o.now, liquid: 0n, deployed: 0n, obligations: [ob], prices: { [o.currency]: o.price }, policy: { ...CALC_POLICY } };
  let wholeLease = 0n;
  for (let k = 0; k < o.months; k++) wholeLease += occurrenceUsdc(ob, ob.firstDue + MONTH * BigInt(k), o.price);
  return {
    perMonth: toUsdc(o.amountLocal, o.localDecimals, o.price.price, o.price.decimals),
    keptLiquid: requiredReserve(state),
    wholeLease,
  };
}
