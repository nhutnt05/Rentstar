#![no_std]
//! MockYieldPool — deterministic-APY yield adapter for the testnet demo.
//! Spec: docs/02_CONTRACTS_SPEC.md §6. Implements `IYieldAdapter`.
//!
//! Accrual is linear on `now() = ledger timestamp + time_offset`. The offset is the pool's own
//! (admin, monotonic): the pool cannot read the vault's `now()` because Soroban prohibits re-entry
//! (vault -> pool -> vault). The demo "+N days" action sets the vault's and the pool's offsets together:
//! `balance = principal + floor(principal × apy × (now − last) / (365d × 10_000))`,
//! settled on every deposit / withdraw / set_apy. Interest is paid from USDC the admin seeds.

use rentstar_shared::{ttl, Error, IYieldAdapter};
use soroban_sdk::{
    contract, contractimpl, contracttype, panic_with_error, token::TokenClient, Address, Env, Vec,
};

pub const YEAR_SECS: i128 = 365 * 24 * 60 * 60;
pub const BPS: i128 = 10_000;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    pub principal: i128,
    pub last: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Usdc,
    TimeOffset,
    Apy,
    Paused,
    Depositors,
    Position(Address),
}

#[contract]
pub struct MockYieldPool;

fn get<V: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, k: &DataKey) -> V {
    env.storage().instance().get(k).unwrap()
}

fn admin(env: &Env) -> Address {
    get(env, &DataKey::Admin)
}

fn require_admin(env: &Env) {
    admin(env).require_auth();
}

fn now(env: &Env) -> u64 {
    let offset: u64 = env
        .storage()
        .instance()
        .get(&DataKey::TimeOffset)
        .unwrap_or(0);
    env.ledger()
        .timestamp()
        .checked_add(offset)
        .unwrap_or_else(|| panic_with_error!(env, Error::MathOverflow))
}

fn usdc(env: &Env) -> TokenClient<'_> {
    TokenClient::new(env, &get::<Address>(env, &DataKey::Usdc))
}

fn position(env: &Env, of: &Address) -> Option<Position> {
    env.storage()
        .persistent()
        .get(&DataKey::Position(of.clone()))
}

/// principal + floor(accrued) at time `t`.
fn value_at(env: &Env, p: &Position, apy: u32, t: u64) -> i128 {
    let dt = t.saturating_sub(p.last) as i128;
    let accrued = p
        .principal
        .checked_mul(apy as i128)
        .and_then(|x| x.checked_mul(dt))
        .unwrap_or_else(|| panic_with_error!(env, Error::MathOverflow))
        / (YEAR_SECS * BPS);
    p.principal + accrued
}

/// Settle `of` at `t`: fold accrued interest into principal.
fn settle(env: &Env, of: &Address, t: u64) -> Position {
    let apy: u32 = get(env, &DataKey::Apy);
    let p = position(env, of).unwrap_or(Position {
        principal: 0,
        last: t,
    });
    Position {
        principal: value_at(env, &p, apy, t),
        last: t,
    }
}

fn save(env: &Env, of: &Address, p: &Position) {
    let key = DataKey::Position(of.clone());
    env.storage().persistent().set(&key, p);
    ttl::bump_persistent(env, &key);
    ttl::bump_instance(env);
}

/// Σ balance of all depositors (principal + accrued) = what the pool owes.
fn total_owed(env: &Env) -> i128 {
    let apy: u32 = get(env, &DataKey::Apy);
    let t = now(env);
    let deps: Vec<Address> = get(env, &DataKey::Depositors);
    let mut sum = 0i128;
    for d in deps.iter() {
        if let Some(p) = position(env, &d) {
            sum += value_at(env, &p, apy, t);
        }
    }
    sum
}

fn positive(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
}

#[contractimpl]
impl MockYieldPool {
    /// Once.
    pub fn init(env: Env, admin: Address, usdc: Address, apy_bps: u32) {
        let s = env.storage().instance();
        if s.has(&DataKey::Admin) {
            panic_with_error!(&env, Error::AlreadyInitialized);
        }
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Usdc, &usdc);
        s.set(&DataKey::TimeOffset, &0u64);
        s.set(&DataKey::Apy, &apy_bps);
        s.set(&DataKey::Paused, &false);
        s.set(&DataKey::Depositors, &Vec::<Address>::new(&env));
        ttl::bump_instance(&env);
    }

    /// Settles every depositor at the old APY first, so a change is never retroactive.
    pub fn set_apy(env: Env, apy_bps: u32) {
        require_admin(&env);
        let t = now(&env);
        let deps: Vec<Address> = get(&env, &DataKey::Depositors);
        for d in deps.iter() {
            let p = settle(&env, &d, t);
            save(&env, &d, &p);
        }
        env.storage().instance().set(&DataKey::Apy, &apy_bps);
        ttl::bump_instance(&env);
    }

    pub fn pause(env: Env) {
        require_admin(&env);
        env.storage().instance().set(&DataKey::Paused, &true);
        ttl::bump_instance(&env);
    }

    pub fn unpause(env: Env) {
        require_admin(&env);
        env.storage().instance().set(&DataKey::Paused, &false);
        ttl::bump_instance(&env);
    }

    /// Demo time travel (admin, monotonic: equal allowed, lower -> TimeOffsetDecrease).
    /// Keep equal to the vault's offset.
    pub fn set_time_offset(env: Env, secs: u64) {
        require_admin(&env);
        let cur: u64 = env
            .storage()
            .instance()
            .get(&DataKey::TimeOffset)
            .unwrap_or(0);
        if secs < cur {
            panic_with_error!(&env, Error::TimeOffsetDecrease);
        }
        env.storage().instance().set(&DataKey::TimeOffset, &secs);
        ttl::bump_instance(&env);
    }

    pub fn now(env: Env) -> u64 {
        now(&env)
    }

    /// MOCK-ONLY demo-reset helper (docs/06 "USDC recycling"). Sends to the admin only the USDC
    /// the pool does not owe: `token_balance − Σ depositor balances` (0 if negative).
    /// It can never reduce what a depositor can withdraw. Returns the amount swept.
    pub fn sweep(env: Env) -> i128 {
        require_admin(&env);
        let me = env.current_contract_address();
        let free = usdc(&env).balance(&me) - total_owed(&env);
        if free > 0 {
            usdc(&env).transfer(&me, &admin(&env), &free);
            free
        } else {
            0
        }
    }

    pub fn total_owed(env: Env) -> i128 {
        total_owed(&env)
    }
}

#[contractimpl]
impl IYieldAdapter for MockYieldPool {
    fn deposit(env: Env, from: Address, amount: i128) {
        from.require_auth();
        positive(&env, amount);
        let mut p = settle(&env, &from, now(&env));
        if position(&env, &from).is_none() {
            let mut deps: Vec<Address> = get(&env, &DataKey::Depositors);
            deps.push_back(from.clone());
            env.storage().instance().set(&DataKey::Depositors, &deps);
        }
        usdc(&env).transfer(&from, &env.current_contract_address(), &amount);
        p.principal += amount;
        save(&env, &from, &p);
    }

    /// Reverts AdapterPaused if paused; InsufficientLiquidity if `amount` > balance or the pool
    /// holds too little USDC (interest seed exhausted).
    fn withdraw(env: Env, to: Address, amount: i128) -> i128 {
        to.require_auth();
        positive(&env, amount);
        if get::<bool>(&env, &DataKey::Paused) {
            panic_with_error!(&env, Error::AdapterPaused);
        }
        let mut p = settle(&env, &to, now(&env));
        let me = env.current_contract_address();
        if amount > p.principal || amount > usdc(&env).balance(&me) {
            panic_with_error!(&env, Error::InsufficientLiquidity);
        }
        p.principal -= amount;
        save(&env, &to, &p);
        usdc(&env).transfer(&me, &to, &amount);
        amount
    }

    fn balance(env: Env, of: Address) -> i128 {
        match position(&env, &of) {
            Some(p) => value_at(&env, &p, get(&env, &DataKey::Apy), now(&env)),
            None => 0,
        }
    }

    fn apy_bps(env: Env) -> u32 {
        get(&env, &DataKey::Apy)
    }

    fn is_paused(env: Env) -> bool {
        get(&env, &DataKey::Paused)
    }
}

#[cfg(test)]
mod test;
