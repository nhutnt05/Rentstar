import {Address} from '@stellar/stellar-sdk';

    /**
 * Event: Paid
 */
export interface PaidEvent {
  name: "Paid";
  data: {
    id: number;
    k: number;
    usdc: bigint;
    price: bigint;
    due: bigint;
    paid_at: bigint;
  };
}

/**
 * Stored config; also the `init` argument (docs/02 calls it InitConfig).
 */
export interface Config {
  agent: string | null;
  buffer: bigint;
  demo_mode: boolean;
  haircut_bps: number;
  horizon_secs: bigint;
  max_deploy_bps: number;
  min_haircut_bps: number;
  min_horizon_secs: bigint;
  owner: string;
  pay_lead_secs: bigint;
  price_adapter: string;
  usdc: string;
  yield_enabled: boolean;
}

/**
 * Union: Status
 */
 export type Status =
  { tag: "Active"; values: void } |
  { tag: "Completed"; values: void } |
  { tag: "Cancelled"; values: void };

/**
 * Event: Deployed
 */
export interface DeployedEvent {
  name: "Deployed";
  data: {
    adapter: string;
    amount: bigint;
  };
}

/**
 * Event: Recalled
 */
export interface RecalledEvent {
  name: "Recalled";
  data: {
    adapter: string;
    amount: bigint;
  };
}

/**
 * One unpaid occurrence, for UI/tests.
 */
export interface LadderRow {
  due: bigint;
  id: number;
  in_horizon: boolean;
  k: number;
  /**
   * `usdc` with the haircut applied (what the reserve holds if inside the horizon).
   */
  reserve: bigint;
  /**
   * USDC to pay at the current (unchecked) price, no haircut.
   */
  usdc: bigint;
}

/**
 * Event: Deposited
 */
export interface DepositedEvent {
  name: "Deposited";
  data: {
    owner: string;
    amount: bigint;
  };
}

/**
 * Event: PolicySet
 */
export interface PolicySetEvent {
  name: "PolicySet";
  data: {
    horizon_secs: bigint;
    haircut_bps: number;
    buffer: bigint;
    max_deploy_bps: number;
  };
}

/**
 * Event: Withdrawn
 */
export interface WithdrawnEvent {
  name: "Withdrawn";
  data: {
    owner: string;
    amount: bigint;
  };
}

/**
 * Struct: Obligation
 */
export interface Obligation {
  amount_local: bigint;
  count: number;
  created_at: bigint;
  currency: string;
  first_due: bigint;
  id: number;
  /**
   * Per contract year, counted from first_due (TR mode).
   */
  indexation_bps: number;
  /**
   * 0 = one-time (count must be 1); otherwise >= 7 days.
   */
  interval_secs: bigint;
  local_decimals: number;
  memo: string;
  paid_count: number;
  payee: string;
  status: Status;
}

/**
 * Event: BreakerSet
 */
export interface BreakerSetEvent {
  name: "BreakerSet";
  data: {
    on: boolean;
  };
}

/**
 * Agent proposal applied by `agent_execute` (docs/02 §5.2). The spec's
 * `deploy/recall: Option<(Address, i128)>` is flattened (Option<tuple/struct> fields cannot be
 * converted to XDR in SDK testutils): `*_adapter = None` means no move; amount is then ignored.
 */
export interface AgentParams {
  deploy_adapter: string | null;
  deploy_amount: bigint;
  haircut_bps: number;
  horizon_secs: bigint;
  recall_adapter: string | null;
  recall_amount: bigint;
}

/**
 * Event: AgentExecuted
 */
export interface AgentExecutedEvent {
  name: "AgentExecuted";
  data: {
    agent: string;
    params: AgentParams;
  };
}

/**
 * `first_due` = earliest unpaid occurrence inside the horizon (0 if the shortfall is buffer only).
 */
export interface TopUpRequiredEvent {
  name: "TopUpRequired";
  data: {
    shortfall: bigint;
    first_due: bigint;
  };
}

/**
 * Event: ObligationAdded
 */
export interface ObligationAddedEvent {
  name: "ObligationAdded";
  data: {
    id: number;
    obligation: Obligation;
  };
}

/**
 * Event: ObligationCancelled
 */
export interface ObligationCancelledEvent {
  name: "ObligationCancelled";
  data: {
    id: number;
  };
}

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
    export type ContractEvent = PaidEvent | DeployedEvent | RecalledEvent | DepositedEvent | PolicySetEvent | WithdrawnEvent | BreakerSetEvent | AgentExecutedEvent | TopUpRequiredEvent | ObligationAddedEvent | ObligationCancelledEvent;
    