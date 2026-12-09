import {Address} from '@stellar/stellar-sdk';

    /**
 * Union: Asset
 */
 export type Asset =
  { tag: "Stellar"; values: readonly [string] } |
  { tag: "Other"; values: readonly [string] };

/**
 * One error enum for every Rentstar contract so codes mean the same thing everywhere.
 * 1..=20 are exactly docs/02 §5.5. 21+ are additions (documented in docs/02).
 */
export const Error = {
  1 : { message: "AlreadyInitialized" },
  2 : { message: "NotAuthorized" },
  3 : { message: "LadderBreach" },
  4 : { message: "PriceUnavailable" },
  5 : { message: "StalePrice" },
  6 : { message: "AdapterNotAllowed" },
  7 : { message: "AdapterPaused" },
  8 : { message: "BreakerOn" },
  9 : { message: "YieldDisabled" },
  10 : { message: "ExposureLimit" },
  11 : { message: "BelowFloor" },
  12 : { message: "NotDue" },
  13 : { message: "AlreadyCompleted" },
  14 : { message: "InsufficientLiquidity" },
  15 : { message: "TooManyObligations" },
  16 : { message: "InvalidObligation" },
  17 : { message: "NotDemoMode" },
  18 : { message: "MathOverflow" },
  19 : { message: "TimeOffsetDecrease" },
  20 : { message: "AdapterNotEmpty" },
  /**
   * MockSep40Oracle: price <= 0, or timestamp not newer than the asset's latest record.
   */
  21 : { message: "InvalidPrice" },
  /**
   * Token amount <= 0 where a positive amount is required.
   */
  22 : { message: "InvalidAmount" }
}

/**
 * Struct: PriceData
 */
export interface PriceData {
  price: bigint;
  timestamp: bigint;
}
    
    