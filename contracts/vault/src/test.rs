extern crate std;

use super::*;
use mock_oracle::{MockSep40Oracle, MockSep40OracleClient};
use mock_yield::{MockYieldPool, MockYieldPoolClient};
use price_adapter::{PriceAdapter, PriceAdapterClient};
use rentstar_shared::Asset;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Events as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Env, Event as _, IntoVal, String,
};

const NOW: u64 = 1_700_000_000;
const MAX_AGE: u64 = 900;
const USDC: i128 = 10_000_000;
/// 0.001 USD per CLP, 14 dp => 45,000 CLP = 45 USDC exactly.
const CLP_PRICE: i128 = 100_000_000_000;

struct T {
    env: Env,
    vault: RentstarVaultClient<'static>,
    token: TokenClient<'static>,
    oracle: MockSep40OracleClient<'static>,
    owner: Address,
    agent: Address,
    landlord: Address,
}

fn cfg(
    _env: &Env,
    owner: &Address,
    agent: &Address,
    usdc: &Address,
    adapter: &Address,
    demo: bool,
) -> Config {
    Config {
        owner: owner.clone(),
        agent: Some(agent.clone()),
        usdc: usdc.clone(),
        price_adapter: adapter.clone(),
        horizon_secs: 35 * DAY,
        haircut_bps: 800,
        buffer: 0,
        min_horizon_secs: 30 * DAY,
        min_haircut_bps: 500,
        max_deploy_bps: 9000,
        pay_lead_secs: 3 * DAY,
        yield_enabled: true,
        demo_mode: demo,
    }
}

fn setup_with(demo: bool) -> (T, Config) {
    setup_vault(demo, None)
}

/// `wasm`: register the vault from a built .wasm instead of the native contract (cost reports).
fn setup_vault(demo: bool, wasm: Option<&[u8]>) -> (T, Config) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    let landlord = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = TokenClient::new(&env, &sac.address());
    StellarAssetClient::new(&env, &sac.address()).mint(&owner, &(1_000 * USDC));

    let oracle = MockSep40OracleClient::new(&env, &env.register(MockSep40Oracle, ()));
    oracle.init(
        &Address::generate(&env),
        &Asset::Other(symbol_short!("USD")),
        &14,
        &300,
    );
    oracle.set_price(&Asset::Other(symbol_short!("CLP")), &CLP_PRICE, &NOW);

    let adapter = PriceAdapterClient::new(&env, &env.register(PriceAdapter, ()));
    adapter.init(&Address::generate(&env), &oracle.address, &MAX_AGE);

    let id = match wasm {
        Some(code) => env.register(code, ()),
        None => env.register(RentstarVault, ()),
    };
    let vault = RentstarVaultClient::new(&env, &id);
    let c = cfg(&env, &owner, &agent, &sac.address(), &adapter.address, demo);
    vault.init(&c);
    (
        T {
            env,
            vault,
            token,
            oracle,
            owner,
            agent,
            landlord,
        },
        c,
    )
}

fn setup() -> T {
    setup_with(true).0
}

fn e(x: Error) -> soroban_sdk::Error {
    x.into()
}

fn memo(env: &Env) -> String {
    String::from_str(env, "rent")
}

/// CLP obligation to the landlord, dec 0, no indexation.
fn add(t: &T, amount: i128, first_due: u64, interval: u64, count: u32) -> u32 {
    t.vault.add_obligation(
        &t.landlord,
        &symbol_short!("CLP"),
        &amount,
        &0,
        &first_due,
        &interval,
        &count,
        &0,
        &memo(&t.env),
    )
}

// ---------- init ----------

#[test]
fn init_twice_fails() {
    let (t, c) = setup_with(true);
    assert_eq!(t.vault.try_init(&c), Err(Ok(e(Error::AlreadyInitialized))));
    assert_eq!(t.vault.config(), c);
    assert!(!t.vault.breaker());
}

#[test]
fn init_validates_floors_and_limits() {
    let (t, c) = setup_with(true);
    let fresh = || RentstarVaultClient::new(&t.env, &t.env.register(RentstarVault, ()));
    let mut bad = c.clone();
    bad.horizon_secs = 29 * DAY;
    assert_eq!(fresh().try_init(&bad), Err(Ok(e(Error::BelowFloor))));
    let mut bad = c.clone();
    bad.haircut_bps = 499;
    assert_eq!(fresh().try_init(&bad), Err(Ok(e(Error::BelowFloor))));
    let mut bad = c.clone();
    bad.max_deploy_bps = 10_001;
    assert_eq!(fresh().try_init(&bad), Err(Ok(e(Error::ExposureLimit))));
    let mut bad = c.clone();
    bad.buffer = -1;
    assert_eq!(fresh().try_init(&bad), Err(Ok(e(Error::InvalidAmount))));
}

// ---------- deposit / withdraw ----------

#[test]
fn deposit_and_withdraw_move_usdc_and_emit_events() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![Deposited {
            owner: t.owner.clone(),
            amount: 100 * USDC
        }
        .to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.liquid(), 100 * USDC);
    assert_eq!(t.vault.total_assets(), 100 * USDC);
    assert_eq!(t.vault.deployed(), 0);

    t.vault.withdraw(&(40 * USDC));
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![Withdrawn {
            owner: t.owner.clone(),
            amount: 40 * USDC
        }
        .to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.liquid(), 60 * USDC);
    assert_eq!(t.token.balance(&t.owner), 940 * USDC);
}

#[test]
fn non_positive_amounts_fail() {
    let t = setup();
    assert_eq!(t.vault.try_deposit(&0), Err(Ok(e(Error::InvalidAmount))));
    assert_eq!(t.vault.try_withdraw(&-1), Err(Ok(e(Error::InvalidAmount))));
}

#[test]
fn withdraw_beyond_excess_is_ladder_breach() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6); // reserve 48.6 USDC
    assert_eq!(t.vault.required_reserve(), 486_000_000);
    let excess = 100 * USDC - 486_000_000;
    assert_eq!(
        t.vault.try_withdraw(&(excess + 1)),
        Err(Ok(e(Error::LadderBreach)))
    );
    assert_eq!(t.vault.liquid(), 100 * USDC); // reverted
    t.vault.withdraw(&excess); // exactly the excess is fine
    assert_eq!(t.vault.liquid(), t.vault.required_reserve());
}

#[test]
#[should_panic]
fn withdraw_requires_owner_auth() {
    let t = setup();
    t.vault.deposit(&(10 * USDC));
    t.env.set_auths(&[]);
    t.vault.withdraw(&USDC);
}

// ---------- add_obligation ----------

#[test]
fn add_obligation_stores_and_emits() {
    let t = setup();
    let id = add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    let events = t.env.events().all().filter_by_contract(&t.vault.address);
    assert_eq!(id, 0);
    assert_eq!(t.env.auths()[0].0, t.owner);
    let o = t.vault.obligation(&0).unwrap();
    assert_eq!(
        (o.paid_count, o.status, o.created_at, o.payee.clone()),
        (0, Status::Active, NOW, t.landlord.clone())
    );
    assert_eq!(
        events,
        std::vec![ObligationAdded {
            id: 0,
            obligation: o
        }
        .to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(add(&t, 1_000, NOW, 0, 1), 1);
    assert_eq!(t.vault.obligations().len(), 2);
    assert_eq!(t.vault.obligation(&7), None);
}

#[test]
fn add_obligation_rejects_invalid_input() {
    let t = setup();
    let cur = symbol_short!("CLP");
    let m = memo(&t.env);
    let lp = t.landlord.clone();
    let try_add = |payee: &Address,
                   amount: i128,
                   dec: u32,
                   first: u64,
                   interval: u64,
                   count: u32,
                   idx: u32,
                   memo: &String| {
        t.vault.try_add_obligation(
            payee, &cur, &amount, &dec, &first, &interval, &count, &idx, memo,
        )
    };
    let bad = Err(Ok(e(Error::InvalidObligation)));
    let f = NOW + DAY;
    assert_eq!(try_add(&lp, 0, 0, f, 30 * DAY, 6, 0, &m), bad, "amount 0");
    assert_eq!(
        try_add(&lp, MAX_AMOUNT_LOCAL + 1, 0, f, 30 * DAY, 6, 0, &m),
        bad,
        "amount too big"
    );
    assert_eq!(try_add(&lp, 1, 19, f, 30 * DAY, 6, 0, &m), bad, "decimals");
    assert_eq!(
        try_add(&lp, 1, 0, NOW - 1, 30 * DAY, 6, 0, &m),
        bad,
        "first_due in the past"
    );
    assert_eq!(
        try_add(&lp, 1, 0, f, 7 * DAY - 1, 6, 0, &m),
        bad,
        "interval < 7 days"
    );
    assert_eq!(try_add(&lp, 1, 0, f, 30 * DAY, 0, 0, &m), bad, "count 0");
    assert_eq!(try_add(&lp, 1, 0, f, 30 * DAY, 37, 0, &m), bad, "count 37");
    assert_eq!(
        try_add(&lp, 1, 0, f, 0, 2, 0, &m),
        bad,
        "one-time with count 2"
    );
    assert_eq!(
        try_add(&lp, 1, 0, f, 30 * DAY, 6, 10_001, &m),
        bad,
        "indexation"
    );
    let long = String::from_str(&t.env, &"x".repeat(65));
    assert_eq!(
        try_add(&lp, 1, 0, f, 30 * DAY, 6, 0, &long),
        bad,
        "memo > 64"
    );
    assert_eq!(
        try_add(&t.vault.address, 1, 0, f, 30 * DAY, 6, 0, &m),
        bad,
        "payee == vault"
    );
    // boundaries that are valid
    assert!(try_add(&lp, 1, 18, f, 7 * DAY, 36, 10_000, &m).is_ok());
    assert!(try_add(&lp, 1, 0, NOW, 0, 1, 0, &m).is_ok());
}

#[test]
fn add_obligation_max_24_active() {
    let t = setup();
    for _ in 0..MAX_OBLIGATIONS {
        add(&t, 1_000, NOW + DAY, 30 * DAY, 1);
    }
    let r = t.vault.try_add_obligation(
        &t.landlord,
        &symbol_short!("CLP"),
        &1_000,
        &0,
        &(NOW + DAY),
        &(30 * DAY),
        &1,
        &0,
        &memo(&t.env),
    );
    assert_eq!(r, Err(Ok(e(Error::TooManyObligations))));
}

#[test]
fn add_obligation_requires_available_price() {
    let t = setup();
    let r = t.vault.try_add_obligation(
        &t.landlord,
        &symbol_short!("TRY"),
        &1_000,
        &2,
        &(NOW + DAY),
        &(30 * DAY),
        &1,
        &0,
        &memo(&t.env),
    );
    assert_eq!(r, Err(Ok(e(Error::PriceUnavailable))));
}

#[test]
fn add_obligation_requires_fresh_price() {
    let t = setup();
    t.env.ledger().set_timestamp(NOW + MAX_AGE + 1);
    let r = t.vault.try_add_obligation(
        &t.landlord,
        &symbol_short!("CLP"),
        &1_000,
        &0,
        &(NOW + 2 * DAY),
        &(30 * DAY),
        &1,
        &0,
        &memo(&t.env),
    );
    assert_eq!(r, Err(Ok(e(Error::StalePrice))));
}

// ---------- required reserve & ladder ----------

#[test]
fn reserve_two_obligations_overlapping_recurrences() {
    let t = setup();
    // A: 45,000 CLP monthly from +10d -> due 10 (40 is outside H=35) => 1 x 48.6
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    // B: 10,000 CLP weekly from +3d -> due 3,10,17,24,31 => 5 x 10.8
    add(&t, 10_000, NOW + 3 * DAY, 7 * DAY, 10);
    assert_eq!(t.vault.required_reserve(), 486_000_000 + 5 * 108_000_000);

    let rows = t.vault.ladder(&35);
    assert_eq!(rows.len(), 6);
    assert!(rows.iter().all(|r| r.in_horizon));
    let r0 = rows.get(0).unwrap();
    assert_eq!(
        (r0.id, r0.k, r0.due, r0.usdc, r0.reserve),
        (0, 0, NOW + 10 * DAY, 450_000_000, 486_000_000)
    );

    let rows = t.vault.ladder(&60); // A: 10,40  B: 3..59 step 7 (9)
    assert_eq!(rows.len(), 11);
    assert_eq!(rows.iter().filter(|r| r.in_horizon).count(), 6);
}

#[test]
fn reserve_includes_overdue_occurrences() {
    let t = setup();
    add(&t, 45_000, NOW + DAY, 30 * DAY, 6);
    t.vault.set_time_offset(&t.owner, &(40 * DAY)); // now = +40d; window to +75d: dues 1 (overdue), 31 (overdue), 61
    assert_eq!(t.vault.now(), NOW + 40 * DAY);
    assert_eq!(t.vault.required_reserve(), 3 * 486_000_000);
    let rows = t.vault.ladder(&0); // only overdue / due-now ones
    assert_eq!(rows.len(), 2);
}

#[test]
fn reserve_includes_buffer_and_follows_price() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    t.vault.set_policy(&(35 * DAY), &800, &(5 * USDC), &9000);
    assert_eq!(t.vault.required_reserve(), 5 * USDC + 486_000_000);
    t.env.ledger().set_timestamp(NOW + 5);
    t.oracle.shock(&Asset::Other(symbol_short!("CLP")), &1200); // 45 -> 50.4 USDC, x1.08 = 54.432
    assert_eq!(t.vault.required_reserve(), 5 * USDC + 544_320_000);
}

#[test]
fn reserve_uses_indexation_per_contract_year() {
    let t = setup();
    // yearly interval: occurrence k=1 falls in contract year 1
    t.vault.add_obligation(
        &t.landlord,
        &symbol_short!("CLP"),
        &45_000,
        &0,
        &(NOW + DAY),
        &YEAR,
        &2,
        &3113,
        &memo(&t.env),
    );
    t.vault.set_time_offset(&t.owner, &YEAR); // window: due +1d (overdue, year 0) and +366d (year 1)
                                    // year 0: 45 USDC; year 1: ceil(45,000 x 1.3113) = 59,009 CLP -> 59.009 USDC
    assert_eq!(t.vault.required_reserve(), 486_000_000 + 637_297_200);
}

// ---------- policy ----------

#[test]
fn set_policy_validates_and_emits() {
    let t = setup();
    assert_eq!(
        t.vault.try_set_policy(&(29 * DAY), &800, &0, &9000),
        Err(Ok(e(Error::BelowFloor)))
    );
    assert_eq!(
        t.vault.try_set_policy(&(35 * DAY), &499, &0, &9000),
        Err(Ok(e(Error::BelowFloor)))
    );
    assert_eq!(
        t.vault.try_set_policy(&(35 * DAY), &800, &0, &10_001),
        Err(Ok(e(Error::ExposureLimit)))
    );
    assert_eq!(
        t.vault.try_set_policy(&(35 * DAY), &800, &-1, &9000),
        Err(Ok(e(Error::InvalidAmount)))
    );
    t.vault.set_policy(&(40 * DAY), &1000, &0, &5000);
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![PolicySet {
            horizon_secs: 40 * DAY,
            haircut_bps: 1000,
            buffer: 0,
            max_deploy_bps: 5000
        }
        .to_xdr(&t.env, &t.vault.address)]
    );
    let c = t.vault.config();
    assert_eq!(
        (c.horizon_secs, c.haircut_bps, c.max_deploy_bps),
        (40 * DAY, 1000, 5000)
    );
}

#[test]
fn set_policy_that_breaks_ladder_reverts() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    t.vault.withdraw(&(100 * USDC - 486_000_000)); // liquid == required
    assert_eq!(
        t.vault.try_set_policy(&(35 * DAY), &900, &0, &9000),
        Err(Ok(e(Error::LadderBreach)))
    );
    assert_eq!(
        t.vault.try_set_policy(&(35 * DAY), &800, &1, &9000),
        Err(Ok(e(Error::LadderBreach)))
    );
    assert_eq!(t.vault.config().haircut_bps, 800); // unchanged
}

// ---------- agent / breaker / time ----------

#[test]
fn breaker_owner_or_agent_trips_owner_resets() {
    let t = setup();
    t.vault.trip_breaker(&t.owner);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![BreakerSet { on: true }.to_xdr(&t.env, &t.vault.address)]
    );
    assert!(t.vault.breaker());
    t.vault.reset_breaker();
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert!(!t.vault.breaker());
    t.vault.trip_breaker(&t.agent);
    assert_eq!(t.env.auths()[0].0, t.agent);
    assert!(t.vault.breaker());
}

#[test]
fn breaker_by_stranger_is_not_authorized() {
    let t = setup();
    let stranger = Address::generate(&t.env);
    assert_eq!(
        t.vault.try_trip_breaker(&stranger),
        Err(Ok(e(Error::NotAuthorized)))
    );
}

#[test]
fn set_agent_replaces_agent() {
    let t = setup();
    let new_agent = Address::generate(&t.env);
    t.vault.set_agent(&Some(new_agent.clone()));
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(
        t.vault.try_trip_breaker(&t.agent),
        Err(Ok(e(Error::NotAuthorized)))
    );
    t.vault.trip_breaker(&new_agent);
    t.vault.set_agent(&None);
    assert_eq!(t.vault.config().agent, None);
}

#[test]
fn time_offset_is_monotonic() {
    let t = setup();
    t.vault.set_time_offset(&t.owner, &100);
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(t.vault.now(), NOW + 100);
    assert_eq!(
        t.vault.try_set_time_offset(&t.owner, &99),
        Err(Ok(e(Error::TimeOffsetDecrease)))
    );
    t.vault.set_time_offset(&t.owner, &100); // equal is allowed
}

#[test]
fn time_offset_only_in_demo_mode() {
    let (t, _) = setup_with(false);
    assert_eq!(
        t.vault.try_set_time_offset(&t.owner, &100),
        Err(Ok(e(Error::NotDemoMode)))
    );
}

#[test]
fn demo_operator_can_move_the_clock_only() {
    let t = setup();
    let op = Address::generate(&t.env);
    assert_eq!(t.vault.demo_operator(), None);
    assert_eq!(
        t.vault.try_set_time_offset(&op, &100),
        Err(Ok(e(Error::NotAuthorized)))
    );
    t.vault.set_demo_operator(&Some(op.clone()));
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(t.vault.demo_operator(), Some(op.clone()));
    t.vault.set_time_offset(&op, &100);
    assert_eq!(t.env.auths()[0].0, op); // the operator signs, not the owner
    assert_eq!(t.vault.now(), NOW + 100);
    assert_eq!(t.vault.time_offset(), 100);
    assert_eq!(
        t.vault.try_set_time_offset(&op, &99),
        Err(Ok(e(Error::TimeOffsetDecrease)))
    );
    t.vault.set_demo_operator(&None);
    assert_eq!(t.vault.demo_operator(), None);
    assert_eq!(
        t.vault.try_set_time_offset(&op, &200),
        Err(Ok(e(Error::NotAuthorized)))
    );
}

#[test]
fn demo_operator_only_in_demo_mode() {
    let (t, _) = setup_with(false);
    let op = Address::generate(&t.env);
    assert_eq!(
        t.vault.try_set_demo_operator(&Some(op)),
        Err(Ok(e(Error::NotDemoMode)))
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn reserve_math_overflow_surfaces() {
    let t = setup();
    // 1e13 CLP at an absurd price: 1e13 * 1e36 overflows i128 inside to_usdc
    t.oracle.set_price(
        &Asset::Other(symbol_short!("CLP")),
        &(10i128.pow(36)),
        &(NOW + 1),
    );
    t.env.ledger().set_timestamp(NOW + 1);
    add(&t, MAX_AMOUNT_LOCAL, NOW + DAY, 30 * DAY, 1);
    t.vault.required_reserve();
}

// =====================================================================================
// Day 3: adapters, deploy_excess, recall, rebalance, pay, cancel
// =====================================================================================

const RESERVE_45K: i128 = 486_000_000; // 45,000 CLP @0.001 = 45 USDC, x1.08

/// Allow-listed pool seeded with 5 USDC. APY 0 so amounts stay exact (the pool accrues on real
/// ledger time; interest itself is tested in mock_yield).
fn with_pool(t: &T) -> MockYieldPoolClient<'static> {
    let pool = MockYieldPoolClient::new(&t.env, &t.env.register(MockYieldPool, ()));
    pool.init(&Address::generate(&t.env), &t.token.address, &0);
    StellarAssetClient::new(&t.env, &t.token.address).mint(&pool.address, &(5 * USDC));
    t.vault.add_adapter(&pool.address);
    pool
}

/// 180 USDC deposit + 45,000 CLP x 6 monthly from +10d (the demo seed). required = 48.6 USDC.
fn seeded() -> (T, MockYieldPoolClient<'static>) {
    let t = setup();
    let pool = with_pool(&t);
    t.vault.deposit(&(180 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    (t, pool)
}

fn shock_clp(t: &T, bps: i32) {
    t.env.ledger().set_timestamp(t.env.ledger().timestamp() + 5);
    t.oracle.shock(&Asset::Other(symbol_short!("CLP")), &bps);
}

// ----- adapters -----

#[test]
fn adapters_allow_list_limits_and_removal() {
    let t = setup();
    let pool = with_pool(&t);
    assert_eq!(t.env.auths()[0].0, t.owner);
    t.vault.add_adapter(&pool.address); // duplicate: no-op
    assert_eq!(t.vault.adapters().len(), 1);
    let p2 = with_pool(&t);
    let _p3 = with_pool(&t);
    let extra = MockYieldPoolClient::new(&t.env, &t.env.register(MockYieldPool, ()));
    assert_eq!(
        t.vault.try_add_adapter(&extra.address),
        Err(Ok(e(Error::AdapterNotAllowed)))
    );
    assert_eq!(
        t.vault.try_remove_adapter(&extra.address),
        Err(Ok(e(Error::AdapterNotAllowed)))
    );

    t.vault.deposit(&(10 * USDC));
    t.vault.deploy_excess(&t.owner, &p2.address, &(5 * USDC));
    assert_eq!(
        t.vault.try_remove_adapter(&p2.address),
        Err(Ok(e(Error::AdapterNotEmpty)))
    );
    t.vault.recall(&t.owner, &p2.address, &(5 * USDC));
    t.vault.remove_adapter(&p2.address);
    assert_eq!(t.vault.adapters().len(), 2);
}

// ----- deploy_excess -----

#[test]
fn deploy_within_excess_with_real_contract_auth() {
    let (t, pool) = seeded();
    let excess = 180 * USDC - RESERVE_45K;
    // Only the owner's signature is mocked: the vault -> pool -> token.transfer authorization
    // must come from authorize_as_current_contract, not from mock_all_auths.
    t.env.mock_auths(&[MockAuth {
        address: &t.owner,
        invoke: &MockAuthInvoke {
            contract: &t.vault.address,
            fn_name: "deploy_excess",
            args: (&t.owner, &pool.address, excess).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    t.vault.deploy_excess(&t.owner, &pool.address, &excess);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![Deployed {
            adapter: pool.address.clone(),
            amount: excess
        }
        .to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.liquid(), RESERVE_45K);
    assert_eq!(t.vault.deployed(), excess);
    assert_eq!(t.vault.total_assets(), 180 * USDC);
}

#[test]
fn deploy_beyond_excess_is_ladder_breach() {
    let (t, pool) = seeded();
    let excess = 180 * USDC - RESERVE_45K;
    assert_eq!(
        t.vault
            .try_deploy_excess(&t.owner, &pool.address, &(excess + 1)),
        Err(Ok(e(Error::LadderBreach)))
    );
    assert_eq!(t.vault.deployed(), 0);
}

#[test]
fn deploy_greedy_90_percent_reverts() {
    // Demo scene: agent's greedy proposal = 90% of total assets.
    let (t, pool) = seeded();
    let greedy = 180 * USDC * 9 / 10;
    assert_eq!(
        t.vault.try_deploy_excess(&t.agent, &pool.address, &greedy),
        Err(Ok(e(Error::LadderBreach)))
    );
}

#[test]
fn deploy_respects_exposure_limit() {
    let t = setup();
    let pool = with_pool(&t);
    t.vault.deposit(&(180 * USDC)); // no obligations: whole balance is excess
    assert_eq!(
        t.vault
            .try_deploy_excess(&t.owner, &pool.address, &(162 * USDC + 1)),
        Err(Ok(e(Error::ExposureLimit)))
    );
    t.vault
        .deploy_excess(&t.agent, &pool.address, &(162 * USDC)); // exactly 90%
    assert_eq!(
        t.vault.try_deploy_excess(&t.owner, &pool.address, &1),
        Err(Ok(e(Error::ExposureLimit)))
    );
}

#[test]
fn deploy_check_order_errors() {
    let (t, pool) = seeded();
    let stranger = Address::generate(&t.env);
    assert_eq!(
        t.vault.try_deploy_excess(&stranger, &pool.address, &USDC),
        Err(Ok(e(Error::NotAuthorized)))
    );
    assert_eq!(
        t.vault.try_deploy_excess(&t.owner, &pool.address, &0),
        Err(Ok(e(Error::InvalidAmount)))
    );
    t.vault.trip_breaker(&t.agent);
    assert_eq!(
        t.vault.try_deploy_excess(&t.owner, &pool.address, &USDC),
        Err(Ok(e(Error::BreakerOn)))
    );
    t.vault.reset_breaker();
    assert_eq!(
        t.vault.try_deploy_excess(&t.owner, &stranger, &USDC),
        Err(Ok(e(Error::AdapterNotAllowed)))
    );
    pool.pause();
    assert_eq!(
        t.vault.try_deploy_excess(&t.owner, &pool.address, &USDC),
        Err(Ok(e(Error::AdapterPaused)))
    );
    pool.unpause();
    t.env.ledger().set_timestamp(NOW + MAX_AGE + 1);
    assert_eq!(
        t.vault.try_deploy_excess(&t.owner, &pool.address, &USDC),
        Err(Ok(e(Error::StalePrice)))
    );
}

#[test]
fn deploy_with_yield_disabled_fails() {
    let (t, c) = setup_with(true);
    let mut tr = c.clone();
    tr.yield_enabled = false; // Türkiye mode
    let v = RentstarVaultClient::new(&t.env, &t.env.register(RentstarVault, ()));
    v.init(&tr);
    v.deposit(&(10 * USDC));
    let pool = with_pool(&t);
    v.add_adapter(&pool.address);
    assert_eq!(
        v.try_deploy_excess(&t.owner, &pool.address, &USDC),
        Err(Ok(e(Error::YieldDisabled)))
    );
}

// ----- recall / rebalance -----

#[test]
fn recall_owner_or_agent_even_with_breaker() {
    let (t, pool) = seeded();
    t.vault
        .deploy_excess(&t.owner, &pool.address, &(100 * USDC));
    t.vault.trip_breaker(&t.owner);
    t.vault.recall(&t.agent, &pool.address, &(40 * USDC));
    assert_eq!(t.env.auths()[0].0, t.agent);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![Recalled {
            adapter: pool.address.clone(),
            amount: 40 * USDC
        }
        .to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.deployed(), 60 * USDC);
    let stranger = Address::generate(&t.env);
    assert_eq!(
        t.vault.try_recall(&stranger, &pool.address, &USDC),
        Err(Ok(e(Error::NotAuthorized)))
    );
    assert_eq!(
        t.vault.try_recall(&t.owner, &stranger, &USDC),
        Err(Ok(e(Error::AdapterNotAllowed)))
    );
}

#[test]
fn shock_then_rebalance_restores_ladder() {
    let (t, pool) = seeded();
    t.vault
        .deploy_excess(&t.owner, &pool.address, &(130 * USDC)); // liquid 50 >= 48.6
    shock_clp(&t, 1200); // 45 -> 50.4 USDC, reserve 54.432
    assert_eq!(t.vault.required_reserve(), 544_320_000);
    assert!(t.vault.liquid() < t.vault.required_reserve());
    // a deploy that the old price allowed (1 USDC: 49 >= 48.6) now reverts
    assert_eq!(
        t.vault.try_deploy_excess(&t.owner, &pool.address, &USDC),
        Err(Ok(e(Error::LadderBreach)))
    );

    t.vault.rebalance();
    // recalls ceil((54.432 - 50) x 1.01) = 4.47632 USDC
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![Recalled {
            adapter: pool.address.clone(),
            amount: 44_763_200
        }
        .to_xdr(&t.env, &t.vault.address)]
    );
    assert!(t.vault.liquid() >= t.vault.required_reserve());
    assert_eq!(t.vault.total_assets(), 180 * USDC);
}

#[test]
fn rebalance_with_paused_pool_emits_topup() {
    let (t, pool) = seeded();
    t.vault
        .deploy_excess(&t.owner, &pool.address, &(130 * USDC));
    shock_clp(&t, 1200);
    pool.pause();
    t.vault.rebalance();
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![TopUpRequired {
            shortfall: 44_320_000,
            first_due: NOW + 10 * DAY
        }
        .to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.liquid(), 50 * USDC); // nothing recalled
    // a direct recall from the paused pool fails (the pool's AdapterPaused propagates)
    assert_eq!(
        t.vault.try_recall(&t.owner, &pool.address, &USDC),
        Err(Ok(e(Error::AdapterPaused)))
    );
}

#[test]
fn rebalance_when_healthy_does_nothing() {
    let (t, pool) = seeded();
    t.vault
        .deploy_excess(&t.owner, &pool.address, &(100 * USDC));
    t.vault.rebalance();
    assert_eq!(
        t.env
            .events()
            .all()
            .filter_by_contract(&t.vault.address)
            .events()
            .len(),
        0
    );
    assert_eq!(t.vault.deployed(), 100 * USDC);
}

// ----- pay -----

#[test]
fn six_monthly_payments_with_time_offset() {
    let t = setup();
    t.vault.deposit(&(300 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    for k in 0..6u32 {
        let due = NOW + 10 * DAY + k as u64 * 30 * DAY;
        t.vault.set_time_offset(&t.owner, &(due - 3 * DAY - NOW)); // exactly pay_lead before due
        t.vault.pay(&0);
        assert_eq!(
            t.env.events().all().filter_by_contract(&t.vault.address),
            std::vec![Paid {
                id: 0,
                k,
                usdc: 45 * USDC,
                price: CLP_PRICE,
                due,
                paid_at: due - 3 * DAY
            }
            .to_xdr(&t.env, &t.vault.address)]
        );
        assert_eq!(t.vault.obligation(&0).unwrap().paid_count, k + 1);
        assert_eq!(t.token.balance(&t.landlord), (k as i128 + 1) * 45 * USDC);
    }
    assert_eq!(t.vault.obligation(&0).unwrap().status, Status::Completed);
    assert_eq!(t.vault.required_reserve(), 0);
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::AlreadyCompleted))));
    assert_eq!(
        t.vault.try_cancel_obligation(&0),
        Err(Ok(e(Error::AlreadyCompleted)))
    );
    assert_eq!(t.vault.liquid(), 300 * USDC - 270 * USDC);
}

#[test]
fn pay_before_lead_window_is_not_due() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::NotDue))));
    t.vault.set_time_offset(&t.owner, &(7 * DAY - 1));
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::NotDue))));
    t.vault.set_time_offset(&t.owner, &(7 * DAY));
    t.vault.pay(&0);
    // next occurrence is 30 days later: not due yet
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::NotDue))));
}

#[test]
fn pay_uses_ceil_no_haircut_and_current_price() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_001, NOW + 10 * DAY, 30 * DAY, 1); // 45.001 USDC
    shock_clp(&t, 1); // price 100_010_000_000 -> 45,001 x 0.00100010 = 45.0055001 -> ceil 450_055_001 stroops
    t.vault.set_time_offset(&t.owner, &(7 * DAY));
    t.vault.pay(&0);
    assert_eq!(t.token.balance(&t.landlord), 450_055_001);
}

#[test]
fn pay_applies_indexation_per_contract_year() {
    let t = setup();
    t.vault.deposit(&(200 * USDC));
    t.vault.add_obligation(
        &t.landlord,
        &symbol_short!("CLP"),
        &45_000,
        &0,
        &(NOW + DAY),
        &YEAR,
        &2,
        &3113,
        &memo(&t.env),
    );
    t.vault.set_time_offset(&t.owner, &YEAR); // both occurrences due (k=1 at +366d, within the 3d lead)
    t.vault.pay(&0); // year 0: 45,000 CLP -> 45 USDC
    assert_eq!(t.token.balance(&t.landlord), 45 * USDC);
    t.vault.pay(&0); // year 1: ceil(45,000 x 1.3113) = 59,009 CLP -> 59.009 USDC, no haircut
    assert_eq!(t.token.balance(&t.landlord), 45 * USDC + 590_090_000);
    assert_eq!(t.vault.obligation(&0).unwrap().status, Status::Completed);
}

#[test]
fn pay_recalls_shortfall_from_pool() {
    let (t, pool) = seeded();
    t.vault
        .deploy_excess(&t.owner, &pool.address, &(180 * USDC - RESERVE_45K)); // liquid 48.6
    shock_clp(&t, 1200); // payment now 50.4 > liquid
    t.vault.set_time_offset(&t.owner, &(7 * DAY));
    t.vault.pay(&0);
    assert_eq!(t.token.balance(&t.landlord), 504_000_000);
    assert_eq!(t.vault.liquid(), 0);
    assert_eq!(t.vault.deployed(), 180 * USDC - RESERVE_45K - 18_000_000);
}

#[test]
fn pay_insufficient_liquidity_when_pool_paused() {
    let (t, pool) = seeded();
    t.vault
        .deploy_excess(&t.owner, &pool.address, &(180 * USDC - RESERVE_45K));
    shock_clp(&t, 1200);
    pool.pause();
    t.vault.set_time_offset(&t.owner, &(7 * DAY));
    assert_eq!(
        t.vault.try_pay(&0),
        Err(Ok(e(Error::InsufficientLiquidity)))
    );
    assert_eq!(t.token.balance(&t.landlord), 0);
}

#[test]
fn pay_works_with_breaker_on_and_needs_no_auth() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    t.vault.trip_breaker(&t.owner);
    t.vault.set_time_offset(&t.owner, &(10 * DAY));
    t.env.set_auths(&[]); // keeper: no signatures at all
    t.vault.pay(&0);
    assert_eq!(t.token.balance(&t.landlord), 45 * USDC);
}

#[test]
fn pay_unknown_id_is_invalid() {
    let t = setup();
    assert_eq!(t.vault.try_pay(&9), Err(Ok(e(Error::InvalidObligation))));
}

// ----- cancel -----

#[test]
fn cancel_requires_owner_and_payee() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    // before cancel 48.6 USDC is reserved, so the full 100 cannot leave
    assert_eq!(t.vault.required_reserve(), RESERVE_45K);
    assert_eq!(
        t.vault.try_withdraw(&(100 * USDC)),
        Err(Ok(e(Error::LadderBreach)))
    );
    t.env.mock_auths(&[MockAuth {
        address: &t.owner,
        invoke: &MockAuthInvoke {
            contract: &t.vault.address,
            fn_name: "cancel_obligation",
            args: (0u32,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(
        t.vault.try_cancel_obligation(&0).is_err(),
        "owner alone must not cancel"
    );
    assert_eq!(t.vault.obligation(&0).unwrap().status, Status::Active);

    t.env.mock_all_auths();
    t.vault.cancel_obligation(&0);
    let signers: std::vec::Vec<Address> = t.env.auths().iter().map(|a| a.0.clone()).collect();
    assert!(signers.contains(&t.owner) && signers.contains(&t.landlord));
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![ObligationCancelled { id: 0 }.to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.obligation(&0).unwrap().status, Status::Cancelled);
    assert_eq!(t.vault.required_reserve(), 0);
    assert_eq!(
        t.vault.try_cancel_obligation(&0),
        Err(Ok(e(Error::InvalidObligation)))
    );
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::InvalidObligation))));
    t.vault.withdraw(&(100 * USDC)); // nothing reserved any more
}

// =====================================================================================
// Day 4: agent_execute
// =====================================================================================

fn params(h: u64, hc: u32, deploy: Option<(Address, i128)>, recall: Option<(Address, i128)>) -> AgentParams {
    let (deploy_adapter, deploy_amount) = deploy.map_or((None, 0), |(a, x)| (Some(a), x));
    let (recall_adapter, recall_amount) = recall.map_or((None, 0), |(a, x)| (Some(a), x));
    AgentParams { horizon_secs: h, haircut_bps: hc, deploy_adapter, deploy_amount, recall_adapter, recall_amount }
}

#[test]
fn agent_greedy_proposal_reverts_ladder_breach() {
    // Demo scene "AI blocked": haircut at the floor, deploy 90% of total assets.
    let (t, pool) = seeded();
    let p = params(35 * DAY, 500, Some((pool.address.clone(), 162 * USDC)), None);
    assert_eq!(t.vault.try_agent_execute(&p), Err(Ok(e(Error::LadderBreach))));
    assert_eq!(t.vault.config().haircut_bps, 800); // nothing applied
    assert_eq!(t.vault.deployed(), 0);
}

#[test]
fn agent_safe_proposal_applies_and_emits() {
    let (t, pool) = seeded();
    // horizon 36d (only the day-10 payment), haircut 1000 => reserve 49.5 USDC; deploy the rest
    let p = params(36 * DAY, 1000, Some((pool.address.clone(), 180 * USDC - 495_000_000)), None);
    t.vault.agent_execute(&p);
    assert_eq!(t.env.auths()[0].0, t.agent);
    let ev = t.env.events().all().filter_by_contract(&t.vault.address);
    let expected = AgentExecuted { agent: t.agent.clone(), params: p.clone() }.to_xdr(&t.env, &t.vault.address);
    assert_eq!(ev.events().last().unwrap(), &expected);
    let c = t.vault.config();
    assert_eq!((c.horizon_secs, c.haircut_bps), (36 * DAY, 1000));
    assert_eq!(t.vault.liquid(), t.vault.required_reserve());
}

#[test]
fn agent_recall_then_deploy_in_one_call() {
    let (t, pool) = seeded();
    t.vault.deploy_excess(&t.owner, &pool.address, &(100 * USDC));
    let p = params(35 * DAY, 800, Some((pool.address.clone(), 10 * USDC)), Some((pool.address.clone(), 30 * USDC)));
    t.vault.agent_execute(&p);
    assert_eq!(t.vault.deployed(), 80 * USDC);
}

#[test]
fn agent_params_below_floor() {
    let (t, _) = seeded();
    assert_eq!(t.vault.try_agent_execute(&params(30 * DAY - 1, 800, None, None)), Err(Ok(e(Error::BelowFloor))));
    assert_eq!(t.vault.try_agent_execute(&params(35 * DAY, 499, None, None)), Err(Ok(e(Error::BelowFloor))));
}

#[test]
fn agent_adapters_must_be_allow_listed() {
    let (t, _) = seeded();
    let rogue = Address::generate(&t.env);
    let d = params(35 * DAY, 800, Some((rogue.clone(), USDC)), None);
    assert_eq!(t.vault.try_agent_execute(&d), Err(Ok(e(Error::AdapterNotAllowed))));
    let r = params(35 * DAY, 800, None, Some((rogue, USDC)));
    assert_eq!(t.vault.try_agent_execute(&r), Err(Ok(e(Error::AdapterNotAllowed))));
}

#[test]
fn agent_deploy_in_tr_mode_is_yield_disabled_but_params_apply() {
    let (t, c) = setup_with(true);
    let mut tr = c.clone();
    tr.yield_enabled = false;
    let v = RentstarVaultClient::new(&t.env, &t.env.register(RentstarVault, ()));
    v.init(&tr);
    v.deposit(&(10 * USDC));
    let pool = with_pool(&t);
    v.add_adapter(&pool.address);
    let p = params(35 * DAY, 900, Some((pool.address.clone(), USDC)), None);
    assert_eq!(v.try_agent_execute(&p), Err(Ok(e(Error::YieldDisabled))));
    v.agent_execute(&params(35 * DAY, 900, None, None));
    assert_eq!(v.config().haircut_bps, 900);
}

#[test]
fn agent_raising_haircut_alone_can_breach() {
    let (t, pool) = seeded();
    t.vault.deploy_excess(&t.owner, &pool.address, &(180 * USDC - RESERVE_45K)); // liquid == required
    assert_eq!(t.vault.try_agent_execute(&params(35 * DAY, 900, None, None)), Err(Ok(e(Error::LadderBreach))));
}

#[test]
fn agent_execute_needs_an_agent() {
    let (t, _) = seeded();
    t.vault.set_agent(&None);
    assert_eq!(t.vault.try_agent_execute(&params(35 * DAY, 800, None, None)), Err(Ok(e(Error::NotAuthorized))));
}

#[test]
#[should_panic]
fn agent_execute_requires_agent_signature() {
    let (t, _) = seeded();
    t.env.mock_auths(&[MockAuth {
        address: &t.owner, // the owner is not the agent
        invoke: &MockAuthInvoke {
            contract: &t.vault.address,
            fn_name: "agent_execute",
            args: (params(35 * DAY, 800, None, None),).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    t.vault.agent_execute(&params(35 * DAY, 800, None, None));
}

// =====================================================================================
// Day 4: invariant — 300 seeded random sequences
// =====================================================================================

/// xorshift64*: deterministic, no new dependency.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

/// After every SUCCESSFUL ladder-checked op (withdraw, deploy_excess, set_policy, agent_execute)
/// liquid >= required must hold. deposit/recall only raise liquid. Shock and time travel are
/// external events that may break the ladder (that is what rebalance/TopUp are for), so the
/// invariant is not asserted after them — but the next checked op must still respect it.
#[test]
fn invariant_300_random_sequences() {
    const SEQUENCES: u64 = 300;
    const OPS: u32 = 25;
    let names = ["deposit", "withdraw", "deploy", "recall", "set_policy", "agent_execute", "shock", "time_travel"];
    let mut ok = [0u32; 8];
    let mut reverted = [0u32; 8];
    let mut checked = 0u32;

    for seed in 1..=SEQUENCES {
        let mut r = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
        let (t, pool) = seeded();
        t.env.cost_estimate().budget().reset_unlimited();
        if r.below(2) == 0 {
            add(&t, 10_000, NOW + 3 * DAY, 7 * DAY, 10); // overlapping weekly obligation
        }
        let mut offset = 0u64;
        for _ in 0..OPS {
            let op = r.below(8) as usize;
            // state a reverted op must leave untouched
            let snap = (
                t.vault.liquid(),
                t.vault.deployed(),
                t.vault.config(),
                t.vault.breaker(),
                t.vault.obligations(),
                t.oracle.lastprice(&Asset::Other(symbol_short!("CLP"))),
            );
            let amt = (1 + r.below(200)) as i128 * USDC / 2; // 0.5 .. 100 USDC
            let res: bool = match op {
                0 => t.vault.try_deposit(&amt).is_ok(),
                1 => t.vault.try_withdraw(&amt).is_ok(),
                2 => t.vault.try_deploy_excess(&t.owner, &pool.address, &amt).is_ok(),
                3 => t.vault.try_recall(&t.agent, &pool.address, &amt).is_ok(),
                4 => {
                    let h = (28 + r.below(20)) * DAY; // some below the 30-day floor
                    let hc = 400 + r.below(1200) as u32; // some below the 500 floor
                    t.vault.try_set_policy(&h, &hc, &((r.below(5) as i128) * USDC), &9000).is_ok()
                }
                5 => {
                    let h = (28 + r.below(20)) * DAY;
                    let hc = 400 + r.below(1200) as u32;
                    let deploy = if r.below(2) == 0 { Some((pool.address.clone(), amt)) } else { None };
                    let recall = if r.below(3) == 0 { Some((pool.address.clone(), amt / 2)) } else { None };
                    t.vault.try_agent_execute(&params(h, hc, deploy, recall)).is_ok()
                }
                6 => {
                    t.env.ledger().set_timestamp(t.env.ledger().timestamp() + 5);
                    let bps = r.below(3001) as i32 - 1500; // -15% .. +15%
                    t.oracle.try_shock(&Asset::Other(symbol_short!("CLP")), &bps).is_ok()
                }
                _ => {
                    offset += r.below(20) * DAY;
                    t.vault.set_time_offset(&t.owner, &offset);
                    pool.set_time_offset(&offset);
                    true
                }
            };
            if res {
                ok[op] += 1
            } else {
                reverted[op] += 1;
                let after = (
                    t.vault.liquid(),
                    t.vault.deployed(),
                    t.vault.config(),
                    t.vault.breaker(),
                    t.vault.obligations(),
                    t.oracle.lastprice(&Asset::Other(symbol_short!("CLP"))),
                );
                assert_eq!(after, snap, "seed {seed}: reverted {} changed state", names[op]);
            }
            if res && matches!(op, 1 | 2 | 4 | 5) {
                checked += 1;
                assert!(
                    t.vault.liquid() >= t.vault.required_reserve(),
                    "seed {seed}: ladder broken after successful {}",
                    names[op]
                );
            }
        }
    }
    std::println!("invariant: {SEQUENCES} sequences x {OPS} ops, {checked} successful ladder-checked ops, every revert state-checked");
    std::println!("{:<14} {:>6} {:>9}", "op", "ok", "reverted");
    for i in 0..8 {
        std::println!("{:<14} {:>6} {:>9}", names[i], ok[i], reverted[i]);
    }
    assert!(checked > 500, "too few successful checked ops to mean anything");
}

// ---------- Day 10 / P1: TTL on keeper paths, worst-case budget ----------

fn obligation_ttl(t: &T, id: u32) -> u32 {
    use soroban_sdk::testutils::storage::Persistent as _;
    t.env.as_contract(&t.vault.address, || {
        t.env.storage().persistent().get_ttl(&DataKey::Obligation(id))
    })
}

fn instance_ttl(t: &T) -> u32 {
    use soroban_sdk::testutils::storage::Instance as _;
    t.env.as_contract(&t.vault.address, || t.env.storage().instance().get_ttl())
}

fn skip_ledgers(t: &T, n: u32) {
    let seq = t.env.ledger().sequence();
    t.env.ledger().set_sequence_number(seq + n);
}

/// A quarterly obligation is not paid for months, so only the keeper's daily rebalance touches
/// it. Before the fix the no-op path bumped nothing and the entry would archive after 30 days.
#[test]
fn rebalance_noop_extends_instance_and_obligation_ttl() {
    use rentstar_shared::ttl::{BUMP_TO, DAY_LEDGERS};
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    let id = add(&t, 1_000, NOW + 80 * DAY, 90 * DAY, 4);
    assert_eq!(obligation_ttl(&t, id), BUMP_TO);
    skip_ledgers(&t, 25 * DAY_LEDGERS);
    assert_eq!(obligation_ttl(&t, id), 5 * DAY_LEDGERS);
    assert_eq!(instance_ttl(&t), 5 * DAY_LEDGERS);
    assert!(t.vault.liquid() >= t.vault.required_reserve()); // the early-return path
    t.vault.rebalance();
    assert_eq!(obligation_ttl(&t, id), BUMP_TO);
    assert_eq!(instance_ttl(&t), BUMP_TO);
}

/// Paying one obligation keeps the other active ones live too.
#[test]
fn pay_extends_ttl_of_other_active_obligations() {
    use rentstar_shared::ttl::{BUMP_TO, DAY_LEDGERS};
    let t = setup();
    t.vault.deposit(&(200 * USDC));
    let monthly = add(&t, 1_000, NOW + DAY, 30 * DAY, 3);
    let yearly = add(&t, 1_000, NOW + 300 * DAY, YEAR, 2);
    skip_ledgers(&t, 25 * DAY_LEDGERS);
    t.vault.pay(&monthly);
    assert_eq!(obligation_ttl(&t, monthly), BUMP_TO);
    assert_eq!(obligation_ttl(&t, yearly), BUMP_TO);
}

/// Worst case the contract allows: 24 obligations x 36 weekly occurrences all inside the horizon,
/// 24 currencies (24 price reads), 3 adapters, and a rebalance that recalls from all three.
/// Prints a cost report (`cargo test worst_case -- --nocapture`) and asserts each call fits the
/// testnet per-tx limits (400M instructions, 40 MiB; `stellar network settings`, 2026-12-14) with
/// a 4x margin, because native test runs under-count Wasm CPU.
/// For Wasm numbers: `stellar contract build`, then run with
/// `RENTSTAR_VAULT_WASM=target/wasm32v1-none/release/rentstar_vault.wasm`.
#[test]
fn worst_case_budget_24_obligations() {
    const TX_MAX_INSNS: u64 = 400_000_000;
    const TX_MAX_MEM: u64 = 41_943_040;
    let wasm = std::env::var("RENTSTAR_VAULT_WASM").ok().map(|p| std::fs::read(p).expect("read wasm"));
    let t = setup_vault(true, wasm.as_deref()).0;
    let env = &t.env;
    env.cost_estimate().budget().reset_unlimited(); // measure, then assert against tx limits
    t.vault.set_policy(&(260 * DAY), &800, &0, &9000);
    let p1 = with_pool(&t);
    let p2 = with_pool(&t);
    let p3 = with_pool(&t);
    t.vault.deposit(&(1_000 * USDC));

    let mut report: std::vec::Vec<(&str, u64, u64)> = std::vec::Vec::new();
    let mut measure = |name: &'static str, env: &Env| {
        let b = env.cost_estimate().budget();
        report.push((name, b.cpu_instruction_cost(), b.memory_bytes_cost()));
    };

    for i in 0..MAX_OBLIGATIONS {
        let cur = Symbol::new(env, &std::format!("C{i:02}"));
        t.oracle.set_price(&Asset::Other(cur.clone()), &CLP_PRICE, &NOW);
        t.vault.add_obligation(
            &t.landlord, &cur, &100, &0, &(NOW + DAY), &(7 * DAY), &MAX_COUNT, &500, &memo(env),
        );
    }
    measure("add_obligation (24th)", env);
    assert_eq!(
        t.vault.try_add_obligation(
            &t.landlord, &symbol_short!("CLP"), &100, &0, &(NOW + DAY), &(7 * DAY), &1, &0, &memo(env)
        ),
        Err(Ok(e(Error::TooManyObligations)))
    );

    let required = t.vault.required_reserve();
    measure("required_reserve", env);
    // 24 x 36 x 0.1 USDC x 1.08 = 93.312 USDC
    assert_eq!(required, 933_120_000);

    t.vault.deploy_excess(&t.owner, &p1.address, &(20 * USDC));
    t.vault.deploy_excess(&t.owner, &p2.address, &(20 * USDC));
    t.vault.deploy_excess(&t.owner, &p3.address, &(860 * USDC));
    measure("deploy_excess", env);

    // C00 strengthens 25x: shortfall ~86.6 USDC, more than pools 1 and 2 hold.
    env.ledger().set_timestamp(NOW + 5);
    t.oracle.set_price(&Asset::Other(Symbol::new(env, "C00")), &(CLP_PRICE * 25), &(NOW + 5));
    assert!(t.vault.liquid() < t.vault.required_reserve());
    t.vault.rebalance();
    measure("rebalance (recall x3)", env);
    assert_eq!(p1.balance(&t.vault.address), 0);
    assert_eq!(p2.balance(&t.vault.address), 0);
    assert!(p3.balance(&t.vault.address) < 860 * USDC);
    assert!(t.vault.liquid() >= t.vault.required_reserve());

    t.vault.rebalance();
    measure("rebalance (no-op)", env);
    t.vault.withdraw(&(USDC / 2)); // within the 1% recall margin
    measure("withdraw", env);
    t.vault.pay(&23);
    measure("pay", env);
    t.vault.ladder(&260);
    measure("ladder(260) view", env);

    let mode = if wasm.is_some() { "vault as Wasm" } else { "native run" };
    std::println!("worst case: 24 obligations x 36 occurrences, 24 prices, 3 adapters ({mode})");
    std::println!("{:<24} {:>14} {:>7} {:>12} {:>7}", "call", "cpu insns", "% tx", "mem bytes", "% tx");
    for (name, cpu, mem) in &report {
        std::println!(
            "{:<24} {:>14} {:>6.1}% {:>12} {:>6.1}%",
            name, cpu, *cpu as f64 * 100.0 / TX_MAX_INSNS as f64, mem, *mem as f64 * 100.0 / TX_MAX_MEM as f64
        );
        assert!(*cpu * 4 < TX_MAX_INSNS, "{name}: {cpu} insns leaves under a 4x margin");
        assert!(*mem * 4 < TX_MAX_MEM, "{name}: {mem} bytes leaves under a 4x margin");
    }
}
