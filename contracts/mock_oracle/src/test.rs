extern crate std;

use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    Env,
};

fn clp() -> Asset {
    Asset::Other(symbol_short!("CLP"))
}

fn setup() -> (Env, MockSep40OracleClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);
    let id = env.register(MockSep40Oracle, ());
    let client = MockSep40OracleClient::new(&env, &id);
    let admin = Address::generate(&env);
    client.init(&admin, &Asset::Other(symbol_short!("USD")), &14, &300);
    (env, client, admin)
}

#[test]
fn init_sets_sep40_views() {
    let (_env, c, _) = setup();
    assert_eq!(c.base(), Asset::Other(symbol_short!("USD")));
    assert_eq!(c.decimals(), 14);
    assert_eq!(c.resolution(), 300);
    assert_eq!(c.assets().len(), 0);
    assert_eq!(c.last_timestamp(), 0);
    assert_eq!(c.lastprice(&clp()), None);
    assert_eq!(c.prices(&clp(), &5), None);
    assert_eq!(c.price(&clp(), &1_000_000), None);
}

#[test]
fn init_twice_fails() {
    let (env, c, _) = setup();
    let r = c.try_init(&Address::generate(&env), &clp(), &14, &300);
    assert_eq!(r, Err(Ok(e(Error::AlreadyInitialized))));
}

#[test]
fn ring_buffer_keeps_last_10_newest_first() {
    let (_env, c, _) = setup();
    for i in 1..=12u64 {
        c.set_price(&clp(), &(i as i128 * 100), &(i * 300));
    }
    let all = c.prices(&clp(), &50).unwrap();
    assert_eq!(all.len(), 10);
    assert_eq!(
        all.get(0).unwrap(),
        PriceData {
            price: 1200,
            timestamp: 3600
        }
    );
    assert_eq!(
        all.get(9).unwrap(),
        PriceData {
            price: 300,
            timestamp: 900
        }
    );
    let five = c.prices(&clp(), &5).unwrap();
    assert_eq!(five.len(), 5);
    assert_eq!(five.get(4).unwrap().price, 800);
    assert_eq!(c.lastprice(&clp()).unwrap().price, 1200);
    assert_eq!(c.last_timestamp(), 3600);
    assert_eq!(c.assets().len(), 1); // no duplicates
}

#[test]
fn price_at_timestamp_exact_or_latest_before() {
    let (_env, c, _) = setup();
    c.set_price(&clp(), &100, &300);
    c.set_price(&clp(), &200, &600);
    assert_eq!(c.price(&clp(), &600).unwrap().price, 200);
    assert_eq!(c.price(&clp(), &599).unwrap().price, 100);
    assert_eq!(c.price(&clp(), &299), None);
}

#[test]
fn assets_and_last_timestamp_across_assets() {
    let (_env, c, _) = setup();
    let tr = Asset::Other(symbol_short!("TRY"));
    c.set_price(&clp(), &100, &900);
    c.set_price(&tr, &100, &600);
    assert_eq!(c.assets(), soroban_sdk::vec![&c.env, clp(), tr]);
    assert_eq!(c.last_timestamp(), 900);
}

#[test]
fn set_price_rejects_non_newer_timestamp() {
    let (_env, c, _) = setup();
    c.set_price(&clp(), &100, &600);
    assert_eq!(
        c.try_set_price(&clp(), &100, &600),
        Err(Ok(e(Error::InvalidPrice)))
    );
    assert_eq!(
        c.try_set_price(&clp(), &100, &300),
        Err(Ok(e(Error::InvalidPrice)))
    );
}

#[test]
fn set_price_rejects_non_positive_price() {
    let (_env, c, _) = setup();
    assert_eq!(
        c.try_set_price(&clp(), &0, &600),
        Err(Ok(e(Error::InvalidPrice)))
    );
    assert_eq!(
        c.try_set_price(&clp(), &-5, &600),
        Err(Ok(e(Error::InvalidPrice)))
    );
}

#[test]
fn set_price_requires_admin_auth() {
    let (env, c, admin) = setup();
    c.set_price(&clp(), &100, &600);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, admin);
}

#[test]
#[should_panic]
fn set_price_without_auth_panics() {
    let env = Env::default();
    let id = env.register(MockSep40Oracle, ());
    let c = MockSep40OracleClient::new(&env, &id);
    c.init(&Address::generate(&env), &clp(), &14, &300);
    c.set_price(&clp(), &100, &600); // no mock_all_auths
}

#[test]
fn shock_scales_last_price_at_now() {
    let (env, c, admin) = setup();
    c.set_price(&clp(), &105_000_000_000, &999_700);
    c.shock(&clp(), &1200);
    assert_eq!(env.auths()[0].0, admin);
    assert_eq!(
        c.lastprice(&clp()).unwrap(),
        PriceData {
            price: 117_600_000_000,
            timestamp: 1_000_000
        }
    );
    env.ledger().set_timestamp(1_000_005);
    c.shock(&clp(), &-1000);
    assert_eq!(c.lastprice(&clp()).unwrap().price, 105_840_000_000);
}

#[test]
fn shock_scales_whole_history_keeping_timestamps() {
    let (_env, c, _) = setup();
    c.set_price(&clp(), &1_000, &999_000);
    c.set_price(&clp(), &2_000, &999_300);
    c.shock(&clp(), &1200);
    let h = c.prices(&clp(), &10).unwrap();
    assert_eq!(h.len(), 3);
    assert_eq!(
        h.get(0).unwrap(),
        PriceData {
            price: 2_240,
            timestamp: 1_000_000
        }
    );
    assert_eq!(
        h.get(1).unwrap(),
        PriceData {
            price: 2_240,
            timestamp: 999_300
        }
    );
    assert_eq!(
        h.get(2).unwrap(),
        PriceData {
            price: 1_120,
            timestamp: 999_000
        }
    );
    assert_eq!(c.last_timestamp(), 1_000_000);
}

#[test]
fn shock_that_rounds_an_old_record_to_zero_fails() {
    let (_env, c, _) = setup();
    c.set_price(&clp(), &1, &999_000);
    c.set_price(&clp(), &1_000, &999_300);
    assert_eq!(c.try_shock(&clp(), &-5000), Err(Ok(e(Error::InvalidPrice))));
    assert_eq!(c.lastprice(&clp()).unwrap().price, 1_000); // reverted, unchanged
}

#[test]
fn shock_unknown_asset_fails() {
    let (_env, c, _) = setup();
    assert_eq!(
        c.try_shock(&clp(), &1200),
        Err(Ok(e(Error::PriceUnavailable)))
    );
}

#[test]
fn shock_to_zero_or_same_ledger_fails() {
    let (_env, c, _) = setup();
    c.set_price(&clp(), &100, &999_000);
    assert_eq!(
        c.try_shock(&clp(), &-10_000),
        Err(Ok(e(Error::InvalidPrice)))
    );
    c.shock(&clp(), &100);
    // second shock in the same ledger second: timestamp not newer
    assert_eq!(c.try_shock(&clp(), &100), Err(Ok(e(Error::InvalidPrice))));
}

#[test]
fn shock_overflow_fails() {
    let (_env, c, _) = setup();
    c.set_price(&clp(), &(i128::MAX / 2), &999_000);
    assert_eq!(c.try_shock(&clp(), &5000), Err(Ok(e(Error::MathOverflow))));
}

/// Contract fns panic with `Error`; `try_*` clients surface it as `soroban_sdk::Error`.
fn e(x: Error) -> soroban_sdk::Error {
    x.into()
}
