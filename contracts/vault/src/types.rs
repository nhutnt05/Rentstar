use soroban_sdk::{contractevent, contracttype, Address, String, Symbol};

pub const DAY: u64 = 86_400;
pub const YEAR: u64 = 365 * DAY;
pub const MAX_OBLIGATIONS: u32 = 24;
pub const MAX_COUNT: u32 = 36;
pub const MIN_INTERVAL: u64 = 7 * DAY;
/// Overflow budget for amount_local (docs/02 §2).
pub const MAX_AMOUNT_LOCAL: i128 = 10_000_000_000_000;
pub const MAX_LOCAL_DECIMALS: u32 = 18;
pub const MAX_MEMO_LEN: u32 = 64;
pub const MAX_INDEXATION_BPS: u32 = 10_000;
pub const MAX_ADAPTERS: u32 = 3;
/// rebalance recalls shortfall + 1%.
pub const REBALANCE_MARGIN_BPS: u32 = 100;

/// Stored config; also the `init` argument (docs/02 calls it InitConfig).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub owner: Address,
    pub agent: Option<Address>,
    pub usdc: Address,
    pub price_adapter: Address,
    pub horizon_secs: u64,
    pub haircut_bps: u32,
    pub buffer: i128,
    pub min_horizon_secs: u64,
    pub min_haircut_bps: u32,
    pub max_deploy_bps: u32,
    pub pay_lead_secs: u64,
    pub yield_enabled: bool,
    pub demo_mode: bool,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Active,
    Completed,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Obligation {
    pub id: u32,
    pub payee: Address,
    pub currency: Symbol,
    pub amount_local: i128,
    pub local_decimals: u32,
    pub first_due: u64,
    /// 0 = one-time (count must be 1); otherwise >= 7 days.
    pub interval_secs: u64,
    pub count: u32,
    pub paid_count: u32,
    /// Per contract year, counted from first_due (TR mode).
    pub indexation_bps: u32,
    pub created_at: u64,
    pub memo: String,
    pub status: Status,
}

/// Agent proposal applied by `agent_execute` (docs/02 §5.2). The spec's
/// `deploy/recall: Option<(Address, i128)>` is flattened (Option<tuple/struct> fields cannot be
/// converted to XDR in SDK testutils): `*_adapter = None` means no move; amount is then ignored.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentParams {
    pub horizon_secs: u64,
    pub haircut_bps: u32,
    pub deploy_adapter: Option<Address>,
    pub deploy_amount: i128,
    pub recall_adapter: Option<Address>,
    pub recall_amount: i128,
}

/// One unpaid occurrence, for UI/tests.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LadderRow {
    pub id: u32,
    pub k: u32,
    pub due: u64,
    /// USDC to pay at the current (unchecked) price, no haircut.
    pub usdc: i128,
    /// `usdc` with the haircut applied (what the reserve holds if inside the horizon).
    pub reserve: i128,
    pub in_horizon: bool,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Config,
    Adapters,
    Breaker,
    TimeOffset,
    NextId,
    Active,
    Obligation(u32),
    /// demo_mode only: extra address allowed to call set_time_offset (Day 7, docs/02 §5.2).
    DemoOperator,
}

// ---------- Events (docs/02 §5.6) ----------

#[contractevent(topics = ["deposit"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposited {
    #[topic]
    pub owner: Address,
    pub amount: i128,
}

#[contractevent(topics = ["withdraw"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrawn {
    #[topic]
    pub owner: Address,
    pub amount: i128,
}

#[contractevent(topics = ["ob_add"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ObligationAdded {
    #[topic]
    pub id: u32,
    pub obligation: Obligation,
}

#[contractevent(topics = ["breaker"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BreakerSet {
    pub on: bool,
}

#[contractevent(topics = ["policy"], data_format = "vec")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicySet {
    pub horizon_secs: u64,
    pub haircut_bps: u32,
    pub buffer: i128,
    pub max_deploy_bps: u32,
}

#[contractevent(topics = ["ob_cancel"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ObligationCancelled {
    #[topic]
    pub id: u32,
}

#[contractevent(topics = ["deploy"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deployed {
    #[topic]
    pub adapter: Address,
    pub amount: i128,
}

#[contractevent(topics = ["recall"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recalled {
    #[topic]
    pub adapter: Address,
    pub amount: i128,
}

/// `first_due` = earliest unpaid occurrence inside the horizon (0 if the shortfall is buffer only).
#[contractevent(topics = ["topup"], data_format = "vec")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TopUpRequired {
    pub shortfall: i128,
    pub first_due: u64,
}

#[contractevent(topics = ["paid"], data_format = "vec")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub id: u32,
    pub k: u32,
    pub usdc: i128,
    pub price: i128,
    pub due: u64,
    pub paid_at: u64,
}

#[contractevent(topics = ["agent"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentExecuted {
    #[topic]
    pub agent: Address,
    pub params: AgentParams,
}
