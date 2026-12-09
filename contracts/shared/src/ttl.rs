//! TTL extension helpers ("extend TTL of instance and touched entries on every write", docs/02 §5.1).

use soroban_sdk::{Env, IntoVal, Val};

/// ~5 s ledgers => 17_280 ledgers per day.
pub const DAY_LEDGERS: u32 = 17_280;
pub const BUMP_THRESHOLD: u32 = 7 * DAY_LEDGERS;
pub const BUMP_TO: u32 = 30 * DAY_LEDGERS;

pub fn bump_instance(env: &Env) {
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_TO);
}

pub fn bump_persistent<K: IntoVal<Env, Val>>(env: &Env, key: &K) {
    env.storage()
        .persistent()
        .extend_ttl(key, BUMP_THRESHOLD, BUMP_TO);
}
