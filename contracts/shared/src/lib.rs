#![no_std]
//! Types, errors, cross-contract clients and integer math shared by all Rentstar contracts.
//! Spec: docs/02_CONTRACTS_SPEC.md §1, §2, §5.5.

use soroban_sdk::{contractclient, contracterror, contracttype, Address, Env, Symbol, Vec};

pub mod math;
pub mod ttl;

#[cfg(test)]
mod test;

// ---------- SEP-40 (Reflector-compatible) ----------
// Matches reflector-network/reflector-contract oracle/src/types.rs (Asset, PriceData).
// Reflector returns PriceData.timestamp in SECONDS (it stores ms internally and divides by 1000).

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// Robust price returned by PriceAdapter.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceInfo {
    pub price: i128,
    pub decimals: u32,
    pub timestamp: u64,
}

/// The read-only subset of SEP-40 that PriceAdapter calls. Implemented by MockSep40Oracle and by
/// the Reflector FX contracts (testnet interface checked with `stellar contract info interface`).
#[contractclient(name = "Sep40Client")]
pub trait Sep40 {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>>;
}

/// What RentstarVault calls on PriceAdapter (docs/02 §4).
#[contractclient(name = "PriceSourceClient")]
pub trait IPriceAdapter {
    fn price(env: Env, currency: Symbol) -> PriceInfo;
    fn price_unchecked(env: Env, currency: Symbol) -> PriceInfo;
}

/// Yield adapter interface (MockYieldPool implements it).
#[contractclient(name = "YieldAdapterClient")]
pub trait IYieldAdapter {
    /// from.require_auth(); pulls USDC
    fn deposit(env: Env, from: Address, amount: i128);
    /// to.require_auth(); returns amount sent
    fn withdraw(env: Env, to: Address, amount: i128) -> i128;
    /// principal + accrued
    fn balance(env: Env, of: Address) -> i128;
    fn apy_bps(env: Env) -> u32;
    fn is_paused(env: Env) -> bool;
}

// ---------- Errors ----------
/// One error enum for every Rentstar contract so codes mean the same thing everywhere.
/// 1..=20 are exactly docs/02 §5.5. 21+ are additions (documented in docs/02).
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotAuthorized = 2,
    LadderBreach = 3,
    PriceUnavailable = 4,
    StalePrice = 5,
    AdapterNotAllowed = 6,
    AdapterPaused = 7,
    BreakerOn = 8,
    YieldDisabled = 9,
    ExposureLimit = 10,
    BelowFloor = 11,
    NotDue = 12,
    AlreadyCompleted = 13,
    InsufficientLiquidity = 14,
    TooManyObligations = 15,
    InvalidObligation = 16,
    NotDemoMode = 17,
    MathOverflow = 18,
    TimeOffsetDecrease = 19,
    AdapterNotEmpty = 20,
    /// MockSep40Oracle: price <= 0, or timestamp not newer than the asset's latest record.
    InvalidPrice = 21,
    /// Token amount <= 0 where a positive amount is required.
    InvalidAmount = 22,
}
