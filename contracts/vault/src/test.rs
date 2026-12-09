extern crate std;

use super::*;
use mock_oracle::{MockSep40Oracle, MockSep40OracleClient};
use price_adapter::{PriceAdapter, PriceAdapterClient};
use rentstar_shared::Asset;
use mock_yield::{MockYieldPool, MockYieldPoolClient};
use soroban_sdk::{
    contract, contractimpl, symbol_short,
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

fn cfg(_env: &Env, owner: &Address, agent: &Address, usdc: &Address, adapter: &Address, demo: bool) -> Config {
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
    oracle.init(&Address::generate(&env), &Asset::Other(symbol_short!("USD")), &14, &300);
    oracle.set_price(&Asset::Other(symbol_short!("CLP")), &CLP_PRICE, &NOW);

    let adapter = PriceAdapterClient::new(&env, &env.register(PriceAdapter, ()));
    adapter.init(&Address::generate(&env), &oracle.address, &MAX_AGE);

    let vault = RentstarVaultClient::new(&env, &env.register(RentstarVault, ()));
    let c = cfg(&env, &owner, &agent, &sac.address(), &adapter.address, demo);
    vault.init(&c);
    (T { env, vault, token, oracle, owner, agent, landlord }, c)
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
    t.vault.add_obligation(&t.landlord, &symbol_short!("CLP"), &amount, &0, &first_due, &interval, &count, &0, &memo(&t.env))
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
        std::vec![Deposited { owner: t.owner.clone(), amount: 100 * USDC }.to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.liquid(), 100 * USDC);
    assert_eq!(t.vault.total_assets(), 100 * USDC);
    assert_eq!(t.vault.deployed(), 0);

    t.vault.withdraw(&(40 * USDC));
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![Withdrawn { owner: t.owner.clone(), amount: 40 * USDC }.to_xdr(&t.env, &t.vault.address)]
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
    assert_eq!(t.vault.try_withdraw(&(excess + 1)), Err(Ok(e(Error::LadderBreach))));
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
    assert_eq!((o.paid_count, o.status, o.created_at, o.payee.clone()), (0, Status::Active, NOW, t.landlord.clone()));
    assert_eq!(events, std::vec![ObligationAdded { id: 0, obligation: o }.to_xdr(&t.env, &t.vault.address)]);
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
    let try_add = |payee: &Address, amount: i128, dec: u32, first: u64, interval: u64, count: u32, idx: u32, memo: &String| {
        t.vault.try_add_obligation(payee, &cur, &amount, &dec, &first, &interval, &count, &idx, memo)
    };
    let bad = Err(Ok(e(Error::InvalidObligation)));
    let f = NOW + DAY;
    assert_eq!(try_add(&lp, 0, 0, f, 30 * DAY, 6, 0, &m), bad, "amount 0");
    assert_eq!(try_add(&lp, MAX_AMOUNT_LOCAL + 1, 0, f, 30 * DAY, 6, 0, &m), bad, "amount too big");
    assert_eq!(try_add(&lp, 1, 19, f, 30 * DAY, 6, 0, &m), bad, "decimals");
    assert_eq!(try_add(&lp, 1, 0, NOW - 1, 30 * DAY, 6, 0, &m), bad, "first_due in the past");
    assert_eq!(try_add(&lp, 1, 0, f, 7 * DAY - 1, 6, 0, &m), bad, "interval < 7 days");
    assert_eq!(try_add(&lp, 1, 0, f, 30 * DAY, 0, 0, &m), bad, "count 0");
    assert_eq!(try_add(&lp, 1, 0, f, 30 * DAY, 37, 0, &m), bad, "count 37");
    assert_eq!(try_add(&lp, 1, 0, f, 0, 2, 0, &m), bad, "one-time with count 2");
    assert_eq!(try_add(&lp, 1, 0, f, 30 * DAY, 6, 10_001, &m), bad, "indexation");
    let long = String::from_str(&t.env, &"x".repeat(65));
    assert_eq!(try_add(&lp, 1, 0, f, 30 * DAY, 6, 0, &long), bad, "memo > 64");
    assert_eq!(try_add(&t.vault.address, 1, 0, f, 30 * DAY, 6, 0, &m), bad, "payee == vault");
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
    let r = t.vault.try_add_obligation(&t.landlord, &symbol_short!("CLP"), &1_000, &0, &(NOW + DAY), &(30 * DAY), &1, &0, &memo(&t.env));
    assert_eq!(r, Err(Ok(e(Error::TooManyObligations))));
}

#[test]
fn add_obligation_requires_available_price() {
    let t = setup();
    let r = t.vault.try_add_obligation(&t.landlord, &symbol_short!("TRY"), &1_000, &2, &(NOW + DAY), &(30 * DAY), &1, &0, &memo(&t.env));
    assert_eq!(r, Err(Ok(e(Error::PriceUnavailable))));
}

#[test]
fn add_obligation_requires_fresh_price() {
    let t = setup();
    t.env.ledger().set_timestamp(NOW + MAX_AGE + 1);
    let r = t.vault.try_add_obligation(&t.landlord, &symbol_short!("CLP"), &1_000, &0, &(NOW + 2 * DAY), &(30 * DAY), &1, &0, &memo(&t.env));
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
    assert_eq!((r0.id, r0.k, r0.due, r0.usdc, r0.reserve), (0, 0, NOW + 10 * DAY, 450_000_000, 486_000_000));

    let rows = t.vault.ladder(&60); // A: 10,40  B: 3..59 step 7 (9)
    assert_eq!(rows.len(), 11);
    assert_eq!(rows.iter().filter(|r| r.in_horizon).count(), 6);
}

#[test]
fn reserve_includes_overdue_occurrences() {
    let t = setup();
    add(&t, 45_000, NOW + DAY, 30 * DAY, 6);
    t.vault.set_time_offset(&(40 * DAY)); // now = +40d; window to +75d: dues 1 (overdue), 31 (overdue), 61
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
    t.vault.add_obligation(&t.landlord, &symbol_short!("CLP"), &45_000, &0, &(NOW + DAY), &YEAR, &2, &3113, &memo(&t.env));
    t.vault.set_time_offset(&YEAR); // window: due +1d (overdue, year 0) and +366d (year 1)
    // year 0: 45 USDC; year 1: ceil(45,000 x 1.3113) = 59,009 CLP -> 59.009 USDC
    assert_eq!(t.vault.required_reserve(), 486_000_000 + 637_297_200);
}

// ---------- policy ----------

#[test]
fn set_policy_validates_and_emits() {
    let t = setup();
    assert_eq!(t.vault.try_set_policy(&(29 * DAY), &800, &0, &9000), Err(Ok(e(Error::BelowFloor))));
    assert_eq!(t.vault.try_set_policy(&(35 * DAY), &499, &0, &9000), Err(Ok(e(Error::BelowFloor))));
    assert_eq!(t.vault.try_set_policy(&(35 * DAY), &800, &0, &10_001), Err(Ok(e(Error::ExposureLimit))));
    assert_eq!(t.vault.try_set_policy(&(35 * DAY), &800, &-1, &9000), Err(Ok(e(Error::InvalidAmount))));
    t.vault.set_policy(&(40 * DAY), &1000, &0, &5000);
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![PolicySet { horizon_secs: 40 * DAY, haircut_bps: 1000, buffer: 0, max_deploy_bps: 5000 }.to_xdr(&t.env, &t.vault.address)]
    );
    let c = t.vault.config();
    assert_eq!((c.horizon_secs, c.haircut_bps, c.max_deploy_bps), (40 * DAY, 1000, 5000));
}

#[test]
fn set_policy_that_breaks_ladder_reverts() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    t.vault.withdraw(&(100 * USDC - 486_000_000)); // liquid == required
    assert_eq!(t.vault.try_set_policy(&(35 * DAY), &900, &0, &9000), Err(Ok(e(Error::LadderBreach))));
    assert_eq!(t.vault.try_set_policy(&(35 * DAY), &800, &1, &9000), Err(Ok(e(Error::LadderBreach))));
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
    assert_eq!(t.vault.try_trip_breaker(&stranger), Err(Ok(e(Error::NotAuthorized))));
}

#[test]
fn set_agent_replaces_agent() {
    let t = setup();
    let new_agent = Address::generate(&t.env);
    t.vault.set_agent(&Some(new_agent.clone()));
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(t.vault.try_trip_breaker(&t.agent), Err(Ok(e(Error::NotAuthorized))));
    t.vault.trip_breaker(&new_agent);
    t.vault.set_agent(&None);
    assert_eq!(t.vault.config().agent, None);
}

#[test]
fn time_offset_is_monotonic() {
    let t = setup();
    t.vault.set_time_offset(&100);
    assert_eq!(t.env.auths()[0].0, t.owner);
    assert_eq!(t.vault.now(), NOW + 100);
    assert_eq!(t.vault.try_set_time_offset(&99), Err(Ok(e(Error::TimeOffsetDecrease))));
    t.vault.set_time_offset(&100); // equal is allowed
}

#[test]
fn time_offset_only_in_demo_mode() {
    let (t, _) = setup_with(false);
    assert_eq!(t.vault.try_set_time_offset(&100), Err(Ok(e(Error::NotDemoMode))));
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn reserve_math_overflow_surfaces() {
    let t = setup();
    // 1e13 CLP at an absurd price: 1e13 * 1e36 overflows i128 inside to_usdc
    t.oracle.set_price(&Asset::Other(symbol_short!("CLP")), &(10i128.pow(36)), &(NOW + 1));
    t.env.ledger().set_timestamp(NOW + 1);
    add(&t, MAX_AMOUNT_LOCAL, NOW + DAY, 30 * DAY, 1);
    t.vault.required_reserve();
}

// =====================================================================================
// Day 3: adapters, deploy_excess, recall, rebalance, pay, cancel
// =====================================================================================

/// Stand-in clock for the pool (spec issue: the pool cannot use the vault as its clock,
/// Soroban prohibits re-entry vault -> pool -> vault). Fixed at NOW => no accrual in tests.
#[contract]
struct TestClock;

#[contractimpl]
impl TestClock {
    pub fn set(env: Env, t: u64) {
        env.storage().instance().set(&0u32, &t);
    }
    pub fn now(env: Env) -> u64 {
        env.storage().instance().get(&0u32).unwrap_or(0)
    }
}

const RESERVE_45K: i128 = 486_000_000; // 45,000 CLP @0.001 = 45 USDC, x1.08

/// Allow-listed pool seeded with 5 USDC of interest.
fn with_pool(t: &T) -> MockYieldPoolClient<'static> {
    let clock = TestClockClient::new(&t.env, &t.env.register(TestClock, ()));
    clock.set(&NOW);
    let pool = MockYieldPoolClient::new(&t.env, &t.env.register(MockYieldPool, ()));
    pool.init(&Address::generate(&t.env), &t.token.address, &clock.address, &800);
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
    assert_eq!(t.vault.try_add_adapter(&extra.address), Err(Ok(e(Error::AdapterNotAllowed))));
    assert_eq!(t.vault.try_remove_adapter(&extra.address), Err(Ok(e(Error::AdapterNotAllowed))));

    t.vault.deposit(&(10 * USDC));
    t.vault.deploy_excess(&t.owner, &p2.address, &(5 * USDC));
    assert_eq!(t.vault.try_remove_adapter(&p2.address), Err(Ok(e(Error::AdapterNotEmpty))));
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
        std::vec![Deployed { adapter: pool.address.clone(), amount: excess }.to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.liquid(), RESERVE_45K);
    assert_eq!(t.vault.deployed(), excess);
    assert_eq!(t.vault.total_assets(), 180 * USDC);
}

#[test]
fn deploy_beyond_excess_is_ladder_breach() {
    let (t, pool) = seeded();
    let excess = 180 * USDC - RESERVE_45K;
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &pool.address, &(excess + 1)), Err(Ok(e(Error::LadderBreach))));
    assert_eq!(t.vault.deployed(), 0);
}

#[test]
fn deploy_greedy_90_percent_reverts() {
    // Demo scene: agent's greedy proposal = 90% of total assets.
    let (t, pool) = seeded();
    let greedy = 180 * USDC * 9 / 10;
    assert_eq!(t.vault.try_deploy_excess(&t.agent, &pool.address, &greedy), Err(Ok(e(Error::LadderBreach))));
}

#[test]
fn deploy_respects_exposure_limit() {
    let t = setup();
    let pool = with_pool(&t);
    t.vault.deposit(&(180 * USDC)); // no obligations: whole balance is excess
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &pool.address, &(162 * USDC + 1)), Err(Ok(e(Error::ExposureLimit))));
    t.vault.deploy_excess(&t.agent, &pool.address, &(162 * USDC)); // exactly 90%
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &pool.address, &1), Err(Ok(e(Error::ExposureLimit))));
}

#[test]
fn deploy_check_order_errors() {
    let (t, pool) = seeded();
    let stranger = Address::generate(&t.env);
    assert_eq!(t.vault.try_deploy_excess(&stranger, &pool.address, &USDC), Err(Ok(e(Error::NotAuthorized))));
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &pool.address, &0), Err(Ok(e(Error::InvalidAmount))));
    t.vault.trip_breaker(&t.agent);
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &pool.address, &USDC), Err(Ok(e(Error::BreakerOn))));
    t.vault.reset_breaker();
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &stranger, &USDC), Err(Ok(e(Error::AdapterNotAllowed))));
    pool.pause();
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &pool.address, &USDC), Err(Ok(e(Error::AdapterPaused))));
    pool.unpause();
    t.env.ledger().set_timestamp(NOW + MAX_AGE + 1);
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &pool.address, &USDC), Err(Ok(e(Error::StalePrice))));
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
    assert_eq!(v.try_deploy_excess(&t.owner, &pool.address, &USDC), Err(Ok(e(Error::YieldDisabled))));
}

// ----- recall / rebalance -----

#[test]
fn recall_owner_or_agent_even_with_breaker() {
    let (t, pool) = seeded();
    t.vault.deploy_excess(&t.owner, &pool.address, &(100 * USDC));
    t.vault.trip_breaker(&t.owner);
    t.vault.recall(&t.agent, &pool.address, &(40 * USDC));
    assert_eq!(t.env.auths()[0].0, t.agent);
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![Recalled { adapter: pool.address.clone(), amount: 40 * USDC }.to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.deployed(), 60 * USDC);
    let stranger = Address::generate(&t.env);
    assert_eq!(t.vault.try_recall(&stranger, &pool.address, &USDC), Err(Ok(e(Error::NotAuthorized))));
    assert_eq!(t.vault.try_recall(&t.owner, &stranger, &USDC), Err(Ok(e(Error::AdapterNotAllowed))));
}

#[test]
fn shock_then_rebalance_restores_ladder() {
    let (t, pool) = seeded();
    t.vault.deploy_excess(&t.owner, &pool.address, &(130 * USDC)); // liquid 50 >= 48.6
    shock_clp(&t, 1200); // 45 -> 50.4 USDC, reserve 54.432
    assert_eq!(t.vault.required_reserve(), 544_320_000);
    assert!(t.vault.liquid() < t.vault.required_reserve());
    // a deploy that the old price allowed (1 USDC: 49 >= 48.6) now reverts
    assert_eq!(t.vault.try_deploy_excess(&t.owner, &pool.address, &USDC), Err(Ok(e(Error::LadderBreach))));

    t.vault.rebalance();
    // recalls ceil((54.432 - 50) x 1.01) = 4.47632 USDC
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![Recalled { adapter: pool.address.clone(), amount: 44_763_200 }.to_xdr(&t.env, &t.vault.address)]
    );
    assert!(t.vault.liquid() >= t.vault.required_reserve());
    assert_eq!(t.vault.total_assets(), 180 * USDC);
}

#[test]
fn rebalance_with_paused_pool_emits_topup() {
    let (t, pool) = seeded();
    t.vault.deploy_excess(&t.owner, &pool.address, &(130 * USDC));
    shock_clp(&t, 1200);
    pool.pause();
    t.vault.rebalance();
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.vault.address),
        std::vec![TopUpRequired { shortfall: 44_320_000, first_due: NOW + 10 * DAY }.to_xdr(&t.env, &t.vault.address)]
    );
    assert_eq!(t.vault.liquid(), 50 * USDC); // nothing recalled
}

#[test]
fn rebalance_when_healthy_does_nothing() {
    let (t, pool) = seeded();
    t.vault.deploy_excess(&t.owner, &pool.address, &(100 * USDC));
    t.vault.rebalance();
    assert_eq!(t.env.events().all().filter_by_contract(&t.vault.address).events().len(), 0);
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
        t.vault.set_time_offset(&(due - 3 * DAY - NOW)); // exactly pay_lead before due
        t.vault.pay(&0);
        assert_eq!(
            t.env.events().all().filter_by_contract(&t.vault.address),
            std::vec![Paid { id: 0, k, usdc: 45 * USDC, price: CLP_PRICE, due, paid_at: due - 3 * DAY }.to_xdr(&t.env, &t.vault.address)]
        );
        assert_eq!(t.vault.obligation(&0).unwrap().paid_count, k + 1);
        assert_eq!(t.token.balance(&t.landlord), (k as i128 + 1) * 45 * USDC);
    }
    assert_eq!(t.vault.obligation(&0).unwrap().status, Status::Completed);
    assert_eq!(t.vault.required_reserve(), 0);
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::AlreadyCompleted))));
    assert_eq!(t.vault.try_cancel_obligation(&0), Err(Ok(e(Error::AlreadyCompleted))));
    assert_eq!(t.vault.liquid(), 300 * USDC - 270 * USDC);
}

#[test]
fn pay_before_lead_window_is_not_due() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::NotDue))));
    t.vault.set_time_offset(&(7 * DAY - 1));
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::NotDue))));
    t.vault.set_time_offset(&(7 * DAY));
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
    t.vault.set_time_offset(&(7 * DAY));
    t.vault.pay(&0);
    assert_eq!(t.token.balance(&t.landlord), 450_055_001);
}

#[test]
fn pay_recalls_shortfall_from_pool() {
    let (t, pool) = seeded();
    t.vault.deploy_excess(&t.owner, &pool.address, &(180 * USDC - RESERVE_45K)); // liquid 48.6
    shock_clp(&t, 1200); // payment now 50.4 > liquid
    t.vault.set_time_offset(&(7 * DAY));
    t.vault.pay(&0);
    assert_eq!(t.token.balance(&t.landlord), 504_000_000);
    assert_eq!(t.vault.liquid(), 0);
    assert_eq!(t.vault.deployed(), 180 * USDC - RESERVE_45K - 18_000_000);
}

#[test]
fn pay_insufficient_liquidity_when_pool_paused() {
    let (t, pool) = seeded();
    t.vault.deploy_excess(&t.owner, &pool.address, &(180 * USDC - RESERVE_45K));
    shock_clp(&t, 1200);
    pool.pause();
    t.vault.set_time_offset(&(7 * DAY));
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::InsufficientLiquidity))));
    assert_eq!(t.token.balance(&t.landlord), 0);
}

#[test]
fn pay_works_with_breaker_on_and_needs_no_auth() {
    let t = setup();
    t.vault.deposit(&(100 * USDC));
    add(&t, 45_000, NOW + 10 * DAY, 30 * DAY, 6);
    t.vault.trip_breaker(&t.owner);
    t.vault.set_time_offset(&(10 * DAY));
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
    t.env.mock_auths(&[MockAuth {
        address: &t.owner,
        invoke: &MockAuthInvoke { contract: &t.vault.address, fn_name: "cancel_obligation", args: (0u32,).into_val(&t.env), sub_invokes: &[] },
    }]);
    assert!(t.vault.try_cancel_obligation(&0).is_err(), "owner alone must not cancel");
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
    assert_eq!(t.vault.try_cancel_obligation(&0), Err(Ok(e(Error::InvalidObligation))));
    assert_eq!(t.vault.try_pay(&0), Err(Ok(e(Error::InvalidObligation))));
    t.vault.withdraw(&(100 * USDC)); // nothing reserved any more
}
