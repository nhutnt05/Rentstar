#![no_std]
//! RentstarVault — obligation-aware USDC vault. Spec: docs/02_CONTRACTS_SPEC.md §5.
//! Day 2: core (§5.1–5.3, 5.5, 5.6). Day 3: adapters, deploy/recall/rebalance, pay, cancel.
//! Day 4: agent_execute.
//!
//! Invariant: after every operation that lowers liquid USDC, `liquid() >= required_reserve()`,
//! enforced by the single private fn `assert_ladder`. Exception: `pay()` (docs/02 §5.4 notes).

mod types;
pub use types::*;

use rentstar_shared::{
    math::{apply_bps_up, index_amount, to_usdc},
    ttl, Error, PriceInfo, PriceSourceClient, YieldAdapterClient,
};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractimpl, panic_with_error,
    token::TokenClient,
    vec, Address, Env, IntoVal, String, Symbol, Vec,
};

#[contract]
pub struct RentstarVault;

// ---------- storage helpers ----------

fn config(env: &Env) -> Config {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

fn save_config(env: &Env, cfg: &Config) {
    env.storage().instance().set(&DataKey::Config, cfg);
    ttl::bump_instance(env);
}

fn adapters(env: &Env) -> Vec<Address> {
    env.storage()
        .instance()
        .get(&DataKey::Adapters)
        .unwrap_or(Vec::new(env))
}

fn active(env: &Env) -> Vec<u32> {
    env.storage()
        .instance()
        .get(&DataKey::Active)
        .unwrap_or(Vec::new(env))
}

fn load_obligation(env: &Env, id: u32) -> Option<Obligation> {
    env.storage().persistent().get(&DataKey::Obligation(id))
}

fn save_obligation(env: &Env, o: &Obligation) {
    let key = DataKey::Obligation(o.id);
    env.storage().persistent().set(&key, o);
    ttl::bump_persistent(env, &key);
}

/// Keeper paths (`rebalance`, `pay`) read every active obligation but only write the one they pay.
/// A long first_due / interval could let an untouched entry's TTL run out, and an archived entry
/// makes every ladder read fail until restored. Bumping here keeps them live while the keeper runs.
fn bump_active(env: &Env) {
    for id in active(env).iter() {
        ttl::bump_persistent(env, &DataKey::Obligation(id));
    }
}

fn time_offset(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::TimeOffset)
        .unwrap_or(0)
}

fn now(env: &Env) -> u64 {
    env.ledger()
        .timestamp()
        .checked_add(time_offset(env))
        .unwrap_or_else(|| panic_with_error!(env, Error::MathOverflow))
}

fn add_u64(env: &Env, a: u64, b: u64) -> u64 {
    a.checked_add(b)
        .unwrap_or_else(|| panic_with_error!(env, Error::MathOverflow))
}

fn add_i128(env: &Env, a: i128, b: i128) -> i128 {
    a.checked_add(b)
        .unwrap_or_else(|| panic_with_error!(env, Error::MathOverflow))
}

fn usdc(env: &Env, cfg: &Config) -> TokenClient<'static> {
    TokenClient::new(env, &cfg.usdc)
}

fn liquid(env: &Env, cfg: &Config) -> i128 {
    usdc(env, cfg).balance(&env.current_contract_address())
}

fn deployed(env: &Env) -> i128 {
    let me = env.current_contract_address();
    let mut sum = 0i128;
    for a in adapters(env).iter() {
        sum = add_i128(env, sum, YieldAdapterClient::new(env, &a).balance(&me));
    }
    sum
}

fn positive(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
}

fn validate_policy(env: &Env, cfg: &Config) {
    if cfg.horizon_secs < cfg.min_horizon_secs || cfg.haircut_bps < cfg.min_haircut_bps {
        panic_with_error!(env, Error::BelowFloor);
    }
    if cfg.max_deploy_bps > 10_000 {
        panic_with_error!(env, Error::ExposureLimit);
    }
    if cfg.buffer < 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
}

// ---------- reserve math (docs/02 §5.3) ----------

fn due_at(env: &Env, o: &Obligation, k: u32) -> u64 {
    let step = o
        .interval_secs
        .checked_mul(k as u64)
        .unwrap_or_else(|| panic_with_error!(env, Error::MathOverflow));
    add_u64(env, o.first_due, step)
}

/// Contract years elapsed at `due`, counted from the first due date.
fn years(o: &Obligation, due: u64) -> u32 {
    (due.saturating_sub(o.first_due) / YEAR) as u32
}

/// USDC for occurrence due at `due`, no haircut, rounded up.
fn occurrence_usdc(env: &Env, o: &Obligation, due: u64, p: &PriceInfo) -> i128 {
    let local = index_amount(env, o.amount_local, o.indexation_bps, years(o, due));
    to_usdc(env, local, o.local_decimals, p.price, p.decimals)
}

/// Calls `f(o, k, due)` for every unpaid occurrence of every active obligation with
/// `due <= until` (overdue ones included). Bounded: 24 obligations × 36 occurrences.
fn for_each_occurrence(env: &Env, until: u64, mut f: impl FnMut(&Obligation, u32, u64)) {
    for id in active(env).iter() {
        let o = load_obligation(env, id).unwrap();
        if o.status != Status::Active {
            continue;
        }
        for k in o.paid_count..o.count {
            let due = due_at(env, &o, k);
            if due > until {
                break;
            }
            f(&o, k, due);
        }
    }
}

fn required_reserve(env: &Env, cfg: &Config) -> i128 {
    let until = add_u64(env, now(env), cfg.horizon_secs);
    let adapter = PriceSourceClient::new(env, &cfg.price_adapter);
    let mut sum = cfg.buffer;
    // One price per obligation (fetched lazily, only if it has an occurrence in the window).
    let mut cached: Option<(u32, PriceInfo)> = None;
    for_each_occurrence(env, until, |o, _k, due| {
        let p = match &cached {
            Some((id, p)) if *id == o.id => p.clone(),
            _ => {
                let p = adapter.price(&o.currency);
                cached = Some((o.id, p.clone()));
                p
            }
        };
        let r = apply_bps_up(env, occurrence_usdc(env, o, due, &p), cfg.haircut_bps);
        sum = add_i128(env, sum, r);
    });
    sum
}

fn require_owner_or_agent(env: &Env, cfg: &Config, caller: &Address) {
    caller.require_auth();
    if *caller != cfg.owner && Some(caller.clone()) != cfg.agent {
        panic_with_error!(env, Error::NotAuthorized);
    }
}

fn require_allowed(env: &Env, adapter: &Address) {
    if !adapters(env).contains(adapter) {
        panic_with_error!(env, Error::AdapterNotAllowed);
    }
}

fn remove_active(env: &Env, id: u32) {
    let mut ids = active(env);
    if let Some(i) = ids.first_index_of(id) {
        ids.remove(i);
    }
    env.storage().instance().set(&DataKey::Active, &ids);
}

/// Withdraw from one adapter into the vault (adapter's `to.require_auth()` is satisfied because
/// the vault is the direct invoker).
fn recall_from(env: &Env, adapter: &Address, amount: i128) {
    YieldAdapterClient::new(env, adapter).withdraw(&env.current_contract_address(), &amount);
    Recalled {
        adapter: adapter.clone(),
        amount,
    }
    .publish(env);
}

/// Recall up to `need` from allow-listed adapters in order, skipping paused ones.
/// Returns the amount recalled.
fn recall_up_to(env: &Env, need: i128) -> i128 {
    let me = env.current_contract_address();
    let mut got = 0i128;
    for a in adapters(env).iter() {
        if got >= need {
            break;
        }
        let pool = YieldAdapterClient::new(env, &a);
        if pool.is_paused() {
            continue;
        }
        let take = pool.balance(&me).min(need - got);
        if take > 0 {
            recall_from(env, &a, take);
            got += take;
        }
    }
    got
}

/// Earliest unpaid occurrence due within the horizon (0 if none).
fn first_due_in_horizon(env: &Env, cfg: &Config) -> u64 {
    let until = add_u64(env, now(env), cfg.horizon_secs);
    let mut first = 0u64;
    for_each_occurrence(env, until, |_o, _k, due| {
        if first == 0 || due < first {
            first = due;
        }
    });
    first
}

/// deploy_excess checks + transfer, WITHOUT the final ladder check (callers end with assert_ladder).
fn deploy(env: &Env, cfg: &Config, adapter: Address, amount: i128) {
    positive(env, amount);
    if breaker(env) {
        panic_with_error!(env, Error::BreakerOn);
    }
    if !cfg.yield_enabled {
        panic_with_error!(env, Error::YieldDisabled);
    }
    require_allowed(env, &adapter);
    let pool = YieldAdapterClient::new(env, &adapter);
    if pool.is_paused() {
        panic_with_error!(env, Error::AdapterPaused);
    }
    // Fresh price: required_reserve uses the staleness-checked price (panics StalePrice).
    required_reserve(env, cfg);
    // Exposure: (deployed + amount) <= max_deploy_bps of total assets (total is unchanged by the move).
    let total = add_i128(env, liquid(env, cfg), deployed(env));
    let after = add_i128(env, deployed(env), amount);
    let lhs = after
        .checked_mul(10_000)
        .unwrap_or_else(|| panic_with_error!(env, Error::MathOverflow));
    let rhs = total
        .checked_mul(cfg.max_deploy_bps as i128)
        .unwrap_or_else(|| panic_with_error!(env, Error::MathOverflow));
    if lhs > rhs {
        panic_with_error!(env, Error::ExposureLimit);
    }
    // Transfer: the adapter pulls USDC with token.transfer(vault -> adapter); that call is one
    // level below us, so authorize it explicitly.
    let me = env.current_contract_address();
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: cfg.usdc.clone(),
                fn_name: Symbol::new(env, "transfer"),
                args: vec![
                    env,
                    me.into_val(env),
                    adapter.into_val(env),
                    amount.into_val(env),
                ],
            },
            sub_invocations: vec![env],
        }),
    ]);
    pool.deposit(&me, &amount);
    ttl::bump_instance(env);
    Deployed { adapter, amount }.publish(env);
}

fn breaker(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&DataKey::Breaker)
        .unwrap_or(false)
}

/// THE ladder check. Every function that lowers liquid USDC ends with this.
fn demo_operator(env: &Env) -> Option<Address> {
    env.storage().instance().get(&DataKey::DemoOperator)
}

fn assert_ladder(env: &Env, cfg: &Config) {
    if liquid(env, cfg) < required_reserve(env, cfg) {
        panic_with_error!(env, Error::LadderBreach);
    }
}

#[contractimpl]
impl RentstarVault {
    /// Once. Validates floors <= values. `demo_mode` can never change afterwards.
    pub fn init(env: Env, cfg: Config) {
        if env.storage().instance().has(&DataKey::Config) {
            panic_with_error!(&env, Error::AlreadyInitialized);
        }
        validate_policy(&env, &cfg);
        save_config(&env, &cfg);
        env.storage().instance().set(&DataKey::Breaker, &false);
        env.storage().instance().set(&DataKey::TimeOffset, &0u64);
        env.storage().instance().set(&DataKey::NextId, &0u32);
        env.storage()
            .instance()
            .set(&DataKey::Active, &Vec::<u32>::new(&env));
        env.storage()
            .instance()
            .set(&DataKey::Adapters, &Vec::<Address>::new(&env));
    }

    /// `ledger.timestamp + time_offset`.
    pub fn now(env: Env) -> u64 {
        now(&env)
    }

    pub fn deposit(env: Env, amount: i128) {
        let cfg = config(&env);
        cfg.owner.require_auth();
        positive(&env, amount);
        usdc(&env, &cfg).transfer(&cfg.owner, &env.current_contract_address(), &amount);
        ttl::bump_instance(&env);
        Deposited {
            owner: cfg.owner,
            amount,
        }
        .publish(&env);
    }

    /// Owner withdraws excess only: ends with `assert_ladder`.
    pub fn withdraw(env: Env, amount: i128) {
        let cfg = config(&env);
        cfg.owner.require_auth();
        positive(&env, amount);
        usdc(&env, &cfg).transfer(&env.current_contract_address(), &cfg.owner, &amount);
        ttl::bump_instance(&env);
        Withdrawn {
            owner: cfg.owner.clone(),
            amount,
        }
        .publish(&env);
        assert_ladder(&env, &cfg);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_obligation(
        env: Env,
        payee: Address,
        currency: Symbol,
        amount_local: i128,
        local_decimals: u32,
        first_due: u64,
        interval_secs: u64,
        count: u32,
        indexation_bps: u32,
        memo: String,
    ) -> u32 {
        let cfg = config(&env);
        cfg.owner.require_auth();
        let t = now(&env);
        let valid = amount_local > 0
            && amount_local <= MAX_AMOUNT_LOCAL
            && local_decimals <= MAX_LOCAL_DECIMALS
            && first_due >= t
            && (1..=MAX_COUNT).contains(&count)
            && if interval_secs == 0 {
                count == 1
            } else {
                interval_secs >= MIN_INTERVAL
            }
            && indexation_bps <= MAX_INDEXATION_BPS
            && memo.len() <= MAX_MEMO_LEN
            && payee != env.current_contract_address();
        if !valid {
            panic_with_error!(&env, Error::InvalidObligation);
        }
        let mut ids = active(&env);
        if ids.len() >= MAX_OBLIGATIONS {
            panic_with_error!(&env, Error::TooManyObligations);
        }
        // Price must be available and fresh (panics PriceUnavailable / StalePrice).
        PriceSourceClient::new(&env, &cfg.price_adapter).price(&currency);

        let id: u32 = env.storage().instance().get(&DataKey::NextId).unwrap();
        let o = Obligation {
            id,
            payee,
            currency,
            amount_local,
            local_decimals,
            first_due,
            interval_secs,
            count,
            paid_count: 0,
            indexation_bps,
            created_at: t,
            memo,
            status: Status::Active,
        };
        save_obligation(&env, &o);
        ids.push_back(id);
        env.storage().instance().set(&DataKey::Active, &ids);
        env.storage().instance().set(&DataKey::NextId, &(id + 1));
        ttl::bump_instance(&env);
        ObligationAdded { id, obligation: o }.publish(&env);
        id
    }

    /// Owner only. All params validated against the floors; ends with `assert_ladder`.
    pub fn set_policy(
        env: Env,
        horizon_secs: u64,
        haircut_bps: u32,
        buffer: i128,
        max_deploy_bps: u32,
    ) {
        let mut cfg = config(&env);
        cfg.owner.require_auth();
        cfg.horizon_secs = horizon_secs;
        cfg.haircut_bps = haircut_bps;
        cfg.buffer = buffer;
        cfg.max_deploy_bps = max_deploy_bps;
        validate_policy(&env, &cfg);
        save_config(&env, &cfg);
        PolicySet {
            horizon_secs,
            haircut_bps,
            buffer,
            max_deploy_bps,
        }
        .publish(&env);
        assert_ladder(&env, &cfg);
    }

    pub fn set_agent(env: Env, agent: Option<Address>) {
        let mut cfg = config(&env);
        cfg.owner.require_auth();
        cfg.agent = agent;
        save_config(&env, &cfg);
    }

    /// Owner or agent. `caller` must sign and be one of them (else NotAuthorized).
    /// Blocks deploy only (pay/recall/rebalance keep working).
    pub fn trip_breaker(env: Env, caller: Address) {
        caller.require_auth();
        let cfg = config(&env);
        if caller != cfg.owner && Some(caller) != cfg.agent {
            panic_with_error!(&env, Error::NotAuthorized);
        }
        env.storage().instance().set(&DataKey::Breaker, &true);
        ttl::bump_instance(&env);
        BreakerSet { on: true }.publish(&env);
    }

    pub fn reset_breaker(env: Env) {
        config(&env).owner.require_auth();
        env.storage().instance().set(&DataKey::Breaker, &false);
        ttl::bump_instance(&env);
        BreakerSet { on: false }.publish(&env);
    }

    /// demo_mode only, monotonic (equal allowed). `caller` must be the owner or the demo operator
    /// (`set_demo_operator`), so a demo server can time-travel without holding the owner's key.
    pub fn set_time_offset(env: Env, caller: Address, secs: u64) {
        caller.require_auth();
        let cfg = config(&env);
        if !cfg.demo_mode {
            panic_with_error!(&env, Error::NotDemoMode);
        }
        if caller != cfg.owner && Some(caller) != demo_operator(&env) {
            panic_with_error!(&env, Error::NotAuthorized);
        }
        if secs < time_offset(&env) {
            panic_with_error!(&env, Error::TimeOffsetDecrease);
        }
        env.storage().instance().set(&DataKey::TimeOffset, &secs);
        ttl::bump_instance(&env);
    }

    /// Owner, demo_mode only. `None` removes the operator. The operator can only move the demo clock.
    pub fn set_demo_operator(env: Env, operator: Option<Address>) {
        let cfg = config(&env);
        cfg.owner.require_auth();
        if !cfg.demo_mode {
            panic_with_error!(&env, Error::NotDemoMode);
        }
        match operator {
            Some(op) => env.storage().instance().set(&DataKey::DemoOperator, &op),
            None => env.storage().instance().remove(&DataKey::DemoOperator),
        }
        ttl::bump_instance(&env);
    }

    pub fn demo_operator(env: Env) -> Option<Address> {
        demo_operator(&env)
    }

    /// Demo clock offset in seconds (`now() - ledger.timestamp`); 0 outside demo mode.
    pub fn time_offset(env: Env) -> u64 {
        time_offset(&env)
    }

    /// Owner and payee must both sign. Active only (Completed -> AlreadyCompleted).
    pub fn cancel_obligation(env: Env, id: u32) {
        let cfg = config(&env);
        let mut o = load_obligation(&env, id)
            .unwrap_or_else(|| panic_with_error!(&env, Error::InvalidObligation));
        cfg.owner.require_auth();
        o.payee.require_auth();
        match o.status {
            Status::Active => {}
            Status::Completed => panic_with_error!(&env, Error::AlreadyCompleted),
            Status::Cancelled => panic_with_error!(&env, Error::InvalidObligation),
        }
        o.status = Status::Cancelled;
        save_obligation(&env, &o);
        remove_active(&env, id);
        ttl::bump_instance(&env);
        ObligationCancelled { id }.publish(&env);
    }

    // ---------- yield adapters ----------

    /// Owner. Allow-list of at most 3; adding an existing adapter is a no-op.
    pub fn add_adapter(env: Env, adapter: Address) {
        config(&env).owner.require_auth();
        let mut list = adapters(&env);
        if list.contains(&adapter) {
            return;
        }
        if list.len() >= MAX_ADAPTERS {
            panic_with_error!(&env, Error::AdapterNotAllowed);
        }
        list.push_back(adapter);
        env.storage().instance().set(&DataKey::Adapters, &list);
        ttl::bump_instance(&env);
    }

    /// Owner. Only when the vault's balance in it is 0 (else AdapterNotEmpty).
    pub fn remove_adapter(env: Env, adapter: Address) {
        config(&env).owner.require_auth();
        let mut list = adapters(&env);
        let i = list
            .first_index_of(&adapter)
            .unwrap_or_else(|| panic_with_error!(&env, Error::AdapterNotAllowed));
        if YieldAdapterClient::new(&env, &adapter).balance(&env.current_contract_address()) != 0 {
            panic_with_error!(&env, Error::AdapterNotEmpty);
        }
        list.remove(i);
        env.storage().instance().set(&DataKey::Adapters, &list);
        ttl::bump_instance(&env);
    }

    /// Owner or agent (`caller`). Check order (docs/02 §5.2): breaker, yield_enabled, allow-list,
    /// paused, fresh price, exposure, transfer, assert_ladder.
    pub fn deploy_excess(env: Env, caller: Address, adapter: Address, amount: i128) {
        let cfg = config(&env);
        require_owner_or_agent(&env, &cfg, &caller);
        deploy(&env, &cfg, adapter, amount);
        assert_ladder(&env, &cfg);
    }

    /// Agent only. Params >= floors (BelowFloor); adapters allow-listed; apply horizon/haircut,
    /// then optional recall, then optional deploy (same checks as deploy_excess); ends with
    /// assert_ladder; emits ("agent", agent) -> AgentParams.
    pub fn agent_execute(env: Env, p: AgentParams) {
        let mut cfg = config(&env);
        let agent = cfg
            .agent
            .clone()
            .unwrap_or_else(|| panic_with_error!(&env, Error::NotAuthorized));
        agent.require_auth();
        if p.horizon_secs < cfg.min_horizon_secs || p.haircut_bps < cfg.min_haircut_bps {
            panic_with_error!(&env, Error::BelowFloor);
        }
        if let Some(a) = &p.recall_adapter {
            require_allowed(&env, a);
        }
        if let Some(a) = &p.deploy_adapter {
            require_allowed(&env, a);
        }
        cfg.horizon_secs = p.horizon_secs;
        cfg.haircut_bps = p.haircut_bps;
        save_config(&env, &cfg);
        if let Some(a) = p.recall_adapter.clone() {
            positive(&env, p.recall_amount);
            recall_from(&env, &a, p.recall_amount);
        }
        if let Some(a) = p.deploy_adapter.clone() {
            deploy(&env, &cfg, a, p.deploy_amount);
        }
        AgentExecuted { agent, params: p }.publish(&env);
        assert_ladder(&env, &cfg);
    }

    /// Owner or agent (`caller`). Not blocked by the breaker. Raises liquid, so no ladder check.
    pub fn recall(env: Env, caller: Address, adapter: Address, amount: i128) {
        let cfg = config(&env);
        require_owner_or_agent(&env, &cfg, &caller);
        positive(&env, amount);
        require_allowed(&env, &adapter);
        recall_from(&env, &adapter, amount);
        ttl::bump_instance(&env);
    }

    /// Anyone. If liquid < required: recall shortfall + 1% from adapters in order (paused ones
    /// skipped, never deploys); if still short emit TopUpRequired{shortfall, first_due}.
    /// Not blocked by the breaker. Always extends the TTL of the instance and active obligations.
    pub fn rebalance(env: Env) {
        let cfg = config(&env);
        let required = required_reserve(&env, &cfg);
        let liq = liquid(&env, &cfg);
        // Keeper heartbeat: extend TTL on every call, including the common no-op path.
        ttl::bump_instance(&env);
        bump_active(&env);
        if liq >= required {
            return;
        }
        let target = apply_bps_up(&env, required - liq, REBALANCE_MARGIN_BPS);
        recall_up_to(&env, target);
        let liq = liquid(&env, &cfg);
        if liq < required {
            TopUpRequired {
                shortfall: required - liq,
                first_due: first_due_in_horizon(&env, &cfg),
            }
            .publish(&env);
        }
    }

    /// Anyone (keeper). docs/02 §5.4: pays occurrence `paid_count` at the oracle price, rounded
    /// up, no haircut, to the registered payee; recalls from adapters if liquid is short.
    /// Not blocked by the breaker. No ladder check: paying settles the very occurrence the
    /// reserve was held for, and rent must not fail because of an unrelated shortfall.
    pub fn pay(env: Env, id: u32) {
        let cfg = config(&env);
        let mut o = load_obligation(&env, id)
            .unwrap_or_else(|| panic_with_error!(&env, Error::InvalidObligation));
        match o.status {
            Status::Active => {}
            Status::Completed => panic_with_error!(&env, Error::AlreadyCompleted),
            Status::Cancelled => panic_with_error!(&env, Error::InvalidObligation),
        }
        let k = o.paid_count;
        let due = due_at(&env, &o, k);
        let t = now(&env);
        if due.saturating_sub(cfg.pay_lead_secs) > t {
            panic_with_error!(&env, Error::NotDue);
        }
        let p = PriceSourceClient::new(&env, &cfg.price_adapter).price(&o.currency);
        let amount = occurrence_usdc(&env, &o, due, &p);
        let liq = liquid(&env, &cfg);
        if liq < amount {
            recall_up_to(&env, amount - liq);
            if liquid(&env, &cfg) < amount {
                panic_with_error!(&env, Error::InsufficientLiquidity);
            }
        }
        usdc(&env, &cfg).transfer(&env.current_contract_address(), &o.payee, &amount);
        o.paid_count += 1;
        if o.paid_count == o.count {
            o.status = Status::Completed;
            remove_active(&env, id);
        }
        save_obligation(&env, &o);
        ttl::bump_instance(&env);
        bump_active(&env);
        Paid {
            id,
            k,
            usdc: amount,
            price: p.price,
            due,
            paid_at: t,
        }
        .publish(&env);
    }

    // ---------- views ----------

    pub fn adapters(env: Env) -> Vec<Address> {
        adapters(&env)
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }

    pub fn breaker(env: Env) -> bool {
        breaker(&env)
    }

    pub fn required_reserve(env: Env) -> i128 {
        required_reserve(&env, &config(&env))
    }

    pub fn liquid(env: Env) -> i128 {
        liquid(&env, &config(&env))
    }

    pub fn deployed(env: Env) -> i128 {
        deployed(&env)
    }

    pub fn total_assets(env: Env) -> i128 {
        add_i128(&env, liquid(&env, &config(&env)), deployed(&env))
    }

    /// Unpaid occurrences due within `days` (overdue included), grouped by obligation in
    /// due order per obligation (not globally sorted). Uses `price_unchecked` so the UI still
    /// renders with a stale price.
    pub fn ladder(env: Env, days: u32) -> Vec<LadderRow> {
        let cfg = config(&env);
        let t = now(&env);
        let until = add_u64(&env, t, (days as u64) * DAY);
        let horizon_end = add_u64(&env, t, cfg.horizon_secs);
        let adapter = PriceSourceClient::new(&env, &cfg.price_adapter);
        let mut rows = Vec::new(&env);
        let mut cached: Option<(u32, PriceInfo)> = None;
        for_each_occurrence(&env, until, |o, k, due| {
            let p = match &cached {
                Some((id, p)) if *id == o.id => p.clone(),
                _ => {
                    let p = adapter.price_unchecked(&o.currency);
                    cached = Some((o.id, p.clone()));
                    p
                }
            };
            let usdc = occurrence_usdc(&env, o, due, &p);
            rows.push_back(LadderRow {
                id: o.id,
                k,
                due,
                usdc,
                reserve: apply_bps_up(&env, usdc, cfg.haircut_bps),
                in_horizon: due <= horizon_end,
            });
        });
        rows
    }

    pub fn obligation(env: Env, id: u32) -> Option<Obligation> {
        load_obligation(&env, id)
    }

    /// Every obligation ever added (active, completed, cancelled), by id.
    pub fn obligations(env: Env) -> Vec<Obligation> {
        let next: u32 = env.storage().instance().get(&DataKey::NextId).unwrap_or(0);
        let mut out = Vec::new(&env);
        for id in 0..next {
            if let Some(o) = load_obligation(&env, id) {
                out.push_back(o);
            }
        }
        out
    }
}

#[cfg(test)]
mod test;
