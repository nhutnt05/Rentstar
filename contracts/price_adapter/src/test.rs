extern crate std;

use super::*;
use mock_oracle::{MockSep40Oracle, MockSep40OracleClient};
use rentstar_shared::PriceData;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, Ledger},
    Env, Vec,
};

const NOW: u64 = 1_000_000;
const MAX_AGE: u64 = 900;

/// Test-only SEP-40 source: `prices` returns None, `lastprice` returns a fixed record.
#[contract]
struct LastOnlyOracle;

#[contractimpl]
impl LastOnlyOracle {
    pub fn decimals(_env: Env) -> u32 {
        14
    }
    pub fn lastprice(_env: Env, _asset: Asset) -> Option<PriceData> {
        Some(PriceData {
            price: 777,
            timestamp: NOW - 10,
        })
    }
    pub fn prices(_env: Env, _asset: Asset, _records: u32) -> Option<Vec<PriceData>> {
        None
    }
}

struct T {
    env: Env,
    oracle: MockSep40OracleClient<'static>,
    adapter: PriceAdapterClient<'static>,
    admin: Address,
}

fn new_oracle(env: &Env, decimals: u32) -> MockSep40OracleClient<'static> {
    let id = env.register(MockSep40Oracle, ());
    let c = MockSep40OracleClient::new(env, &id);
    c.init(
        &Address::generate(env),
        &Asset::Other(symbol_short!("USD")),
        &decimals,
        &300,
    );
    c
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let oracle = new_oracle(&env, 14);
    let adapter = PriceAdapterClient::new(&env, &env.register(PriceAdapter, ()));
    let admin = Address::generate(&env);
    adapter.init(&admin, &oracle.address, &MAX_AGE);
    T {
        env,
        oracle,
        adapter,
        admin,
    }
}

fn clp() -> Symbol {
    symbol_short!("CLP")
}

/// Push prices oldest -> newest, 300 s apart, ending at `NOW - 0`.
fn feed(o: &MockSep40OracleClient, cur: Symbol, prices: &[i128]) {
    let n = prices.len() as u64;
    for (i, p) in prices.iter().enumerate() {
        o.set_price(
            &Asset::Other(cur.clone()),
            p,
            &(NOW - (n - 1 - i as u64) * 300),
        );
    }
}

#[test]
fn median_of_five() {
    let t = setup();
    feed(&t.oracle, clp(), &[100, 300, 200, 500, 400]);
    let p = t.adapter.price(&clp());
    assert_eq!(
        p,
        PriceInfo {
            price: 300,
            decimals: 14,
            timestamp: NOW
        }
    );
}

#[test]
fn median_uses_only_newest_five() {
    let t = setup();
    feed(&t.oracle, clp(), &[9_000, 9_000, 9_000, 1, 2, 3, 4, 5]);
    assert_eq!(t.adapter.price(&clp()).price, 3);
}

#[test]
fn even_count_takes_higher_middle() {
    let t = setup();
    feed(&t.oracle, clp(), &[100, 400, 200, 300]);
    assert_eq!(t.adapter.price(&clp()).price, 300);
}

#[test]
fn single_record() {
    let t = setup();
    feed(&t.oracle, clp(), &[42]);
    assert_eq!(t.adapter.price(&clp()).price, 42);
}

#[test]
fn decimals_come_from_source() {
    let t = setup();
    let o7 = new_oracle(&t.env, 7);
    feed(&o7, clp(), &[10_500]);
    t.adapter.set_source(&o7.address);
    assert_eq!(t.adapter.price(&clp()).decimals, 7);
}

#[test]
fn falls_back_to_lastprice() {
    let t = setup();
    let id = t.env.register(LastOnlyOracle, ());
    t.adapter.set_source(&id);
    assert_eq!(
        t.adapter.price(&clp()),
        PriceInfo {
            price: 777,
            decimals: 14,
            timestamp: NOW - 10
        }
    );
}

#[test]
fn unknown_currency_is_unavailable() {
    let t = setup();
    assert_eq!(
        t.adapter.try_price(&clp()),
        Err(Ok(e(Error::PriceUnavailable)))
    );
    assert_eq!(
        t.adapter.try_price_unchecked(&clp()),
        Err(Ok(e(Error::PriceUnavailable)))
    );
}

#[test]
fn stale_price_rejected_but_unchecked_ok() {
    let t = setup();
    feed(&t.oracle, clp(), &[100]);
    t.env.ledger().set_timestamp(NOW + MAX_AGE); // exactly max_age: still fresh
    assert_eq!(t.adapter.price(&clp()).price, 100);
    t.env.ledger().set_timestamp(NOW + MAX_AGE + 1);
    assert_eq!(t.adapter.try_price(&clp()), Err(Ok(e(Error::StalePrice))));
    assert_eq!(t.adapter.price_unchecked(&clp()).price, 100);
}

#[test]
fn set_max_age_changes_staleness() {
    let t = setup();
    feed(&t.oracle, clp(), &[100]);
    t.env.ledger().set_timestamp(NOW + 2 * MAX_AGE);
    t.adapter.set_max_age(&(3 * MAX_AGE));
    assert_eq!(t.adapter.price(&clp()).price, 100);
}

#[test]
fn currency_source_override_and_reset() {
    let t = setup();
    feed(&t.oracle, clp(), &[100]);
    let other = new_oracle(&t.env, 14);
    feed(&other, clp(), &[200]);
    t.adapter
        .set_currency_source(&clp(), &Some(other.address.clone()));
    assert_eq!(t.adapter.price(&clp()).price, 200);
    t.adapter.set_currency_source(&clp(), &None);
    assert_eq!(t.adapter.price(&clp()).price, 100);
}

#[test]
fn init_twice_fails() {
    let t = setup();
    let r = t.adapter.try_init(&t.admin, &t.oracle.address, &MAX_AGE);
    assert_eq!(r, Err(Ok(e(Error::AlreadyInitialized))));
}

#[test]
fn setters_require_admin_auth() {
    let t = setup();
    t.adapter.set_max_age(&1);
    assert_eq!(t.env.auths()[0].0, t.admin);
    t.adapter.set_source(&t.oracle.address);
    assert_eq!(t.env.auths()[0].0, t.admin);
    t.adapter.set_currency_source(&clp(), &None);
    assert_eq!(t.env.auths()[0].0, t.admin);
}

#[test]
#[should_panic]
fn set_source_without_auth_panics() {
    let env = Env::default();
    let adapter = PriceAdapterClient::new(&env, &env.register(PriceAdapter, ()));
    let src = Address::generate(&env);
    adapter.init(&Address::generate(&env), &src, &MAX_AGE);
    adapter.set_source(&src); // no mock_all_auths
}

/// One shock() must move the median of 5 immediately (shock scales the stored history),
/// and fresh relayer prices take the median back over after 3 newer records.
#[test]
fn single_shock_moves_median_then_relayer_takes_over() {
    let t = setup();
    let a = Asset::Other(clp());
    feed(
        &t.oracle,
        clp(),
        &[100_000, 100_000, 100_000, 100_000, 100_000],
    );
    t.env.ledger().set_timestamp(NOW + 5);
    t.oracle.shock(&a, &1200);
    assert_eq!(
        t.adapter.price(&clp()),
        PriceInfo {
            price: 112_000,
            decimals: 14,
            timestamp: NOW + 5
        }
    );
    for i in 1..=3u64 {
        t.oracle.set_price(&a, &100_000, &(NOW + 5 + i * 300));
    }
    t.env.ledger().set_timestamp(NOW + 5 + 900);
    assert_eq!(t.adapter.price(&clp()).price, 100_000);
}

/// Contract fns panic with `Error`; `try_*` clients surface it as `soroban_sdk::Error`.
fn e(x: Error) -> soroban_sdk::Error {
    x.into()
}

#[test]
fn price_extends_instance_ttl() {
    use rentstar_shared::ttl::{BUMP_TO, DAY_LEDGERS};
    use soroban_sdk::testutils::storage::Instance as _;
    let t = setup();
    feed(&t.oracle, clp(), &[42]);
    let ttl = || {
        t.env
            .as_contract(&t.adapter.address, || t.env.storage().instance().get_ttl())
    };
    assert_eq!(ttl(), BUMP_TO);
    // 25 days with no admin write: the TTL drops under the 7-day threshold.
    let seq = t.env.ledger().sequence();
    t.env.ledger().set_sequence_number(seq + 25 * DAY_LEDGERS);
    assert_eq!(ttl(), 5 * DAY_LEDGERS);
    t.adapter.price(&clp());
    assert_eq!(ttl(), BUMP_TO);
}
