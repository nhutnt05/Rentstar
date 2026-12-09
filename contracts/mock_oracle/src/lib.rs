#![no_std]
//! MockSep40Oracle — SEP-40 shaped price feed on testnet, fed by the relayer with Reflector
//! MAINNET prices. Spec: docs/02_CONTRACTS_SPEC.md §3. Timestamps are seconds (like Reflector).

use rentstar_shared::{ttl, Asset, Error, PriceData};
use soroban_sdk::{contract, contractimpl, contracttype, panic_with_error, Address, Env, Vec};

/// Ring buffer length per asset.
pub const HISTORY_LEN: u32 = 10;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Base,
    Decimals,
    Resolution,
    Assets,
    LastTs,
    History(Asset),
}

#[contract]
pub struct MockSep40Oracle;

fn history(env: &Env, asset: &Asset) -> Option<Vec<PriceData>> {
    env.storage()
        .persistent()
        .get(&DataKey::History(asset.clone()))
}

fn require_admin(env: &Env) {
    let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
    admin.require_auth();
}

/// Push a record newest-first; keep the last HISTORY_LEN.
fn push(env: &Env, asset: Asset, price: i128, timestamp: u64) {
    if price <= 0 {
        panic_with_error!(env, Error::InvalidPrice);
    }
    let key = DataKey::History(asset.clone());
    let mut h: Vec<PriceData> = match history(env, &asset) {
        Some(h) => h,
        None => {
            let mut assets: Vec<Asset> = env.storage().instance().get(&DataKey::Assets).unwrap();
            assets.push_back(asset.clone());
            env.storage().instance().set(&DataKey::Assets, &assets);
            Vec::new(env)
        }
    };
    if let Some(newest) = h.first() {
        if timestamp <= newest.timestamp {
            panic_with_error!(env, Error::InvalidPrice);
        }
    }
    h.push_front(PriceData { price, timestamp });
    while h.len() > HISTORY_LEN {
        h.pop_back();
    }
    env.storage().persistent().set(&key, &h);
    ttl::bump_persistent(env, &key);

    let last: u64 = env.storage().instance().get(&DataKey::LastTs).unwrap_or(0);
    if timestamp > last {
        env.storage().instance().set(&DataKey::LastTs, &timestamp);
    }
    ttl::bump_instance(env);
}

#[contractimpl]
impl MockSep40Oracle {
    /// Once. Spec defaults: decimals = 14, resolution = 300 (pass them explicitly).
    pub fn init(env: Env, admin: Address, base: Asset, decimals: u32, resolution: u32) {
        let s = env.storage().instance();
        if s.has(&DataKey::Admin) {
            panic_with_error!(&env, Error::AlreadyInitialized);
        }
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Base, &base);
        s.set(&DataKey::Decimals, &decimals);
        s.set(&DataKey::Resolution, &resolution);
        s.set(&DataKey::Assets, &Vec::<Asset>::new(&env));
        ttl::bump_instance(&env);
    }

    // ----- SEP-40 views -----

    pub fn base(env: Env) -> Asset {
        env.storage().instance().get(&DataKey::Base).unwrap()
    }

    pub fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Decimals).unwrap()
    }

    pub fn resolution(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Resolution).unwrap()
    }

    pub fn assets(env: Env) -> Vec<Asset> {
        env.storage().instance().get(&DataKey::Assets).unwrap()
    }

    pub fn last_timestamp(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::LastTs).unwrap_or(0)
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        history(&env, &asset)?.first()
    }

    /// Newest first, at most `records`.
    pub fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let h = history(&env, &asset)?;
        Some(h.slice(0..records.min(h.len())))
    }

    /// Exact match or the latest record with timestamp <= `timestamp`.
    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        history(&env, &asset)?
            .iter()
            .find(|p| p.timestamp <= timestamp)
    }

    // ----- admin -----

    /// Timestamp must be newer than the asset's latest record; price > 0 (else InvalidPrice).
    pub fn set_price(env: Env, asset: Asset, price: i128, timestamp: u64) {
        require_admin(&env);
        push(&env, asset, price, timestamp);
    }

    /// Scales EVERY stored record of `asset` by `(10_000 + bps) / 10_000` (floor), then pushes
    /// `last × (10_000 + bps) / 10_000` at ledger `now`. Scaling the history makes a median-of-5
    /// reader (PriceAdapter) see the shock at once; later relayer pushes gradually replace it.
    /// Mock-only behaviour, labelled in the UI.
    /// Positive bps = local currency strengthens (USD per unit up => more USDC needed).
    pub fn shock(env: Env, asset: Asset, bps: i32) {
        require_admin(&env);
        let h = match history(&env, &asset) {
            Some(h) if !h.is_empty() => h,
            _ => panic_with_error!(&env, Error::PriceUnavailable),
        };
        let factor = 10_000i128 + bps as i128;
        let scale = |p: i128| -> i128 {
            match p.checked_mul(factor) {
                Some(x) if x / 10_000 > 0 => x / 10_000,
                Some(_) => panic_with_error!(&env, Error::InvalidPrice),
                None => panic_with_error!(&env, Error::MathOverflow),
            }
        };
        let mut scaled: Vec<PriceData> = Vec::new(&env);
        for p in h.iter() {
            scaled.push_back(PriceData {
                price: scale(p.price),
                timestamp: p.timestamp,
            });
        }
        let new_price = scaled.first().unwrap().price;
        env.storage()
            .persistent()
            .set(&DataKey::History(asset.clone()), &scaled);
        push(&env, asset, new_price, env.ledger().timestamp());
    }
}

#[cfg(test)]
mod test;
