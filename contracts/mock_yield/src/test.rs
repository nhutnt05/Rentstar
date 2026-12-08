extern crate std;

use super::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::Address as _,
    token::{StellarAssetClient, TokenClient},
    Env,
};

const USDC: i128 = 10_000_000; // 1 USDC = 1e7 base units
const DAY: u64 = 86_400;

/// Stand-in for the vault's `now()`.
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

struct T {
    env: Env,
    pool: MockYieldPoolClient<'static>,
    token: TokenClient<'static>,
    mint: StellarAssetClient<'static>,
    clock: TestClockClient<'static>,
    admin: Address,
    vault: Address,
}

impl T {
    fn advance(&self, secs: u64) {
        self.clock.set(&(self.clock.now() + secs));
    }
}

fn setup(apy: u32) -> T {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = TokenClient::new(&env, &sac.address());
    let mint = StellarAssetClient::new(&env, &sac.address());
    let clock = TestClockClient::new(&env, &env.register(TestClock, ()));
    clock.set(&1_000_000);
    let pool = MockYieldPoolClient::new(&env, &env.register(MockYieldPool, ()));
    pool.init(&admin, &sac.address(), &clock.address, &apy);
    let vault = Address::generate(&env);
    mint.mint(&vault, &(1_000 * USDC));
    T { env, pool, token, mint, clock, admin, vault }
}

/// Admin seeds `amount` of interest USDC into the pool.
fn seed(t: &T, amount: i128) {
    t.mint.mint(&t.pool.address, &amount);
}

fn e(x: Error) -> soroban_sdk::Error {
    x.into()
}

// ---------- IYieldAdapter ----------

#[test]
fn deposit_then_linear_accrual() {
    let t = setup(800);
    t.pool.deposit(&t.vault, &(100 * USDC));
    assert_eq!(t.token.balance(&t.pool.address), 100 * USDC);
    assert_eq!(t.pool.balance(&t.vault), 100 * USDC);
    t.advance(365 * DAY);
    assert_eq!(t.pool.balance(&t.vault), 108 * USDC);
    t.advance(365 * DAY / 2);
    assert_eq!(t.pool.balance(&t.vault), 112 * USDC); // linear on principal (not compounded)
    assert_eq!(t.pool.apy_bps(), 800);
    assert_eq!(t.pool.balance(&Address::generate(&t.env)), 0);
}

#[test]
fn deposit_settles_accrued_interest() {
    let t = setup(800);
    t.pool.deposit(&t.vault, &(100 * USDC));
    t.advance(365 * DAY);
    t.pool.deposit(&t.vault, &(100 * USDC)); // principal becomes 108 + 100
    t.advance(365 * DAY);
    assert_eq!(t.pool.balance(&t.vault), 208 * USDC + 208 * USDC * 8 / 100);
}

#[test]
fn withdraw_pays_principal_and_interest_from_seed() {
    let t = setup(800);
    seed(&t, 10 * USDC);
    t.pool.deposit(&t.vault, &(100 * USDC));
    t.advance(365 * DAY);
    let bal = t.pool.balance(&t.vault);
    assert_eq!(t.pool.withdraw(&t.vault, &bal), 108 * USDC);
    assert_eq!(t.token.balance(&t.vault), 1_008 * USDC);
    assert_eq!(t.pool.balance(&t.vault), 0);
    assert_eq!(t.token.balance(&t.pool.address), 2 * USDC); // 10 seed − 8 interest
}

#[test]
fn auth_is_required_from_depositor() {
    let t = setup(800);
    t.pool.deposit(&t.vault, &(10 * USDC));
    assert_eq!(t.env.auths()[0].0, t.vault);
    t.pool.withdraw(&t.vault, &(10 * USDC));
    assert_eq!(t.env.auths()[0].0, t.vault);
}

#[test]
fn withdraw_when_paused_fails_then_works_after_unpause() {
    let t = setup(800);
    t.pool.deposit(&t.vault, &(10 * USDC));
    t.pool.pause();
    assert!(t.pool.is_paused());
    assert_eq!(t.pool.try_withdraw(&t.vault, &USDC), Err(Ok(e(Error::AdapterPaused))));
    t.pool.unpause();
    assert_eq!(t.pool.withdraw(&t.vault, &USDC), USDC);
}

#[test]
fn withdraw_more_than_balance_fails() {
    let t = setup(800);
    t.pool.deposit(&t.vault, &(10 * USDC));
    assert_eq!(t.pool.try_withdraw(&t.vault, &(11 * USDC)), Err(Ok(e(Error::InsufficientLiquidity))));
}

#[test]
fn withdraw_interest_without_seed_fails() {
    let t = setup(800);
    t.pool.deposit(&t.vault, &(100 * USDC));
    t.advance(365 * DAY);
    // owed 108, pool holds 100 (no interest seed)
    assert_eq!(t.pool.try_withdraw(&t.vault, &(108 * USDC)), Err(Ok(e(Error::InsufficientLiquidity))));
    assert_eq!(t.pool.withdraw(&t.vault, &(100 * USDC)), 100 * USDC);
}

#[test]
fn non_positive_amounts_fail() {
    let t = setup(800);
    assert_eq!(t.pool.try_deposit(&t.vault, &0), Err(Ok(e(Error::InvalidAmount))));
    assert_eq!(t.pool.try_withdraw(&t.vault, &-1), Err(Ok(e(Error::InvalidAmount))));
}

#[test]
fn init_twice_fails() {
    let t = setup(800);
    let r = t.pool.try_init(&t.admin, &t.token.address, &t.clock.address, &800);
    assert_eq!(r, Err(Ok(e(Error::AlreadyInitialized))));
}

#[test]
fn set_apy_is_not_retroactive() {
    let t = setup(800);
    t.pool.deposit(&t.vault, &(100 * USDC));
    t.advance(365 * DAY);
    t.pool.set_apy(&0);
    assert_eq!(t.env.auths()[0].0, t.admin);
    t.advance(365 * DAY);
    assert_eq!(t.pool.balance(&t.vault), 108 * USDC);
}

#[test]
fn set_clock_switches_time_source() {
    let t = setup(800);
    t.pool.deposit(&t.vault, &(100 * USDC));
    let c2 = TestClockClient::new(&t.env, &t.env.register(TestClock, ()));
    c2.set(&(1_000_000 + 365 * DAY));
    t.pool.set_clock(&c2.address);
    assert_eq!(t.env.auths()[0].0, t.admin);
    assert_eq!(t.pool.balance(&t.vault), 108 * USDC);
}

#[test]
#[should_panic]
fn admin_fns_require_admin_auth() {
    let env = Env::default();
    let pool = MockYieldPoolClient::new(&env, &env.register(MockYieldPool, ()));
    let a = Address::generate(&env);
    pool.init(&a, &a, &a, &800);
    pool.pause(); // no mock_all_auths
}

// ---------- sweep (mock-only demo-reset helper) ----------

#[test]
fn sweep_with_no_deposits_returns_whole_seed_to_admin() {
    let t = setup(800);
    seed(&t, 5 * USDC);
    assert_eq!(t.pool.sweep(), 5 * USDC);
    assert_eq!(t.env.auths()[0].0, t.admin);
    assert_eq!(t.token.balance(&t.admin), 5 * USDC);
    assert_eq!(t.token.balance(&t.pool.address), 0);
}

#[test]
fn sweep_with_active_deposit_cannot_reduce_what_vault_can_withdraw() {
    let t = setup(800);
    seed(&t, 5 * USDC);
    t.pool.deposit(&t.vault, &(100 * USDC));
    t.advance(365 * DAY / 2); // owed = 104
    let owed = t.pool.balance(&t.vault);
    assert_eq!(owed, 104 * USDC);
    assert_eq!(t.pool.total_owed(), owed);

    assert_eq!(t.pool.sweep(), 1 * USDC); // 105 held − 104 owed
    assert_eq!(t.pool.balance(&t.vault), owed); // unchanged
    assert_eq!(t.token.balance(&t.pool.address), owed); // pool still covers it exactly
    assert_eq!(t.pool.sweep(), 0); // nothing more to take

    assert_eq!(t.pool.withdraw(&t.vault, &owed), owed); // vault gets everything
    assert_eq!(t.token.balance(&t.vault), 900 * USDC + owed);
}

#[test]
fn sweep_takes_nothing_when_owed_exceeds_holdings() {
    let t = setup(800);
    seed(&t, 1 * USDC);
    t.pool.deposit(&t.vault, &(100 * USDC));
    t.advance(365 * DAY); // owed 108 > held 101
    assert_eq!(t.pool.sweep(), 0);
    assert_eq!(t.token.balance(&t.pool.address), 101 * USDC);
    assert_eq!(t.token.balance(&t.admin), 0);
}

#[test]
fn sweep_counts_every_depositor() {
    let t = setup(800);
    seed(&t, 10 * USDC);
    let other = Address::generate(&t.env);
    t.mint.mint(&other, &(50 * USDC));
    t.pool.deposit(&t.vault, &(100 * USDC));
    t.pool.deposit(&other, &(50 * USDC));
    t.advance(365 * DAY / 2); // owed 104 + 52 = 156, held 160
    assert_eq!(t.pool.total_owed(), 156 * USDC);
    assert_eq!(t.pool.sweep(), 4 * USDC);
    assert_eq!(t.pool.withdraw(&t.vault, &(104 * USDC)), 104 * USDC);
    assert_eq!(t.pool.withdraw(&other, &(52 * USDC)), 52 * USDC);
}

#[test]
#[should_panic]
fn sweep_requires_admin_auth() {
    let env = Env::default();
    let pool = MockYieldPoolClient::new(&env, &env.register(MockYieldPool, ()));
    let a = Address::generate(&env);
    pool.init(&a, &a, &a, &800);
    pool.sweep(); // no mock_all_auths
}
