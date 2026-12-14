#![no_std]
//! PriceAdapter — robust price from any SEP-40 source (MockSep40Oracle or Reflector).
//! Spec: docs/02_CONTRACTS_SPEC.md §4. `now` = env.ledger().timestamp() (real time).

use rentstar_shared::{ttl, Asset, Error, PriceInfo, Sep40Client};
use soroban_sdk::{contract, contractimpl, contracttype, panic_with_error, Address, Env, Symbol};

/// Records requested from the source for the median.
pub const MEDIAN_RECORDS: u32 = 5;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Source,
    MaxAge,
    CurrencySource(Symbol),
}

#[contract]
pub struct PriceAdapter;

fn require_admin(env: &Env) {
    let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
    admin.require_auth();
}

fn source_for(env: &Env, currency: &Symbol) -> Address {
    let s = env.storage().instance();
    s.get(&DataKey::CurrencySource(currency.clone()))
        .unwrap_or_else(|| s.get(&DataKey::Source).unwrap())
}

/// Median of up to 5 newest records (even count -> higher middle, conservative for reserves);
/// falls back to lastprice; PriceUnavailable if neither yields a positive price.
/// `timestamp` = newest record used (freshness of the feed).
fn fetch(env: &Env, currency: Symbol) -> PriceInfo {
    let src = Sep40Client::new(env, &source_for(env, &currency));
    let asset = Asset::Other(currency);
    let decimals = src.decimals();

    if let Some(list) = src.prices(&asset, &MEDIAN_RECORDS) {
        let mut buf = [0i128; MEDIAN_RECORDS as usize];
        let mut n = 0usize;
        let mut ts = 0u64;
        for p in list.iter().take(MEDIAN_RECORDS as usize) {
            if p.price > 0 {
                buf[n] = p.price;
                n += 1;
                ts = ts.max(p.timestamp);
            }
        }
        if n > 0 {
            let used = &mut buf[..n];
            used.sort_unstable();
            return PriceInfo {
                price: used[n / 2],
                decimals,
                timestamp: ts,
            };
        }
    }
    match src.lastprice(&asset) {
        Some(p) if p.price > 0 => PriceInfo {
            price: p.price,
            decimals,
            timestamp: p.timestamp,
        },
        _ => panic_with_error!(env, Error::PriceUnavailable),
    }
}

#[contractimpl]
impl PriceAdapter {
    /// Once. `source` is any SEP-40 contract.
    pub fn init(env: Env, admin: Address, source: Address, max_age_secs: u64) {
        let s = env.storage().instance();
        if s.has(&DataKey::Admin) {
            panic_with_error!(&env, Error::AlreadyInitialized);
        }
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Source, &source);
        s.set(&DataKey::MaxAge, &max_age_secs);
        ttl::bump_instance(&env);
    }

    pub fn set_source(env: Env, source: Address) {
        require_admin(&env);
        env.storage().instance().set(&DataKey::Source, &source);
        ttl::bump_instance(&env);
    }

    pub fn set_max_age(env: Env, secs: u64) {
        require_admin(&env);
        env.storage().instance().set(&DataKey::MaxAge, &secs);
        ttl::bump_instance(&env);
    }

    /// Per-currency override (e.g. real Reflector testnet); None = default source.
    pub fn set_currency_source(env: Env, currency: Symbol, source: Option<Address>) {
        require_admin(&env);
        let key = DataKey::CurrencySource(currency);
        match source {
            Some(a) => env.storage().instance().set(&key, &a),
            None => env.storage().instance().remove(&key),
        }
        ttl::bump_instance(&env);
    }

    /// Panics StalePrice if `now - timestamp > max_age`. Extends the instance TTL: the vault's
    /// keeper paths call this every day, while admin writes (the only other bump) are rare.
    pub fn price(env: Env, currency: Symbol) -> PriceInfo {
        ttl::bump_instance(&env);
        let info = fetch(&env, currency);
        let max_age: u64 = env.storage().instance().get(&DataKey::MaxAge).unwrap();
        if env.ledger().timestamp().saturating_sub(info.timestamp) > max_age {
            panic_with_error!(&env, Error::StalePrice);
        }
        info
    }

    /// Same as `price` without the staleness check (for display).
    pub fn price_unchecked(env: Env, currency: Symbol) -> PriceInfo {
        fetch(&env, currency)
    }
}

#[cfg(test)]
mod test;
