//! Integer-only money math (docs/02 §2). Every helper uses checked arithmetic and panics with
//! `Error::MathOverflow` (#18) on overflow or on an out-of-domain input (negative amount/price,
//! divisor <= 0). Rounding is always UP (in favour of the payee).
//! Vectors: fixtures/math_vectors.json (shared with packages/engine).

use crate::Error;
use soroban_sdk::{panic_with_error, Env};

pub const USDC_DECIMALS: u32 = 7;
pub const BPS: i128 = 10_000;
pub const MAX_INDEX_YEARS: u32 = 5;

fn overflow(env: &Env) -> ! {
    panic_with_error!(env, Error::MathOverflow)
}

fn mul(env: &Env, a: i128, b: i128) -> i128 {
    a.checked_mul(b).unwrap_or_else(|| overflow(env))
}

/// ceil(a / b) for a >= 0, b > 0.
pub fn ceil_div(env: &Env, a: i128, b: i128) -> i128 {
    if a < 0 || b <= 0 {
        overflow(env)
    }
    let q = a / b;
    // q + 1 cannot overflow: a remainder implies b >= 2, so q <= i128::MAX / 2.
    if a % b == 0 {
        q
    } else {
        q + 1
    }
}

pub fn pow10(env: &Env, n: u32) -> i128 {
    10i128.checked_pow(n).unwrap_or_else(|| overflow(env))
}

/// Local minor units -> USDC base units (7 dp), rounded UP.
pub fn to_usdc(env: &Env, amount_local: i128, local_dec: u32, price: i128, price_dec: u32) -> i128 {
    let num = mul(
        env,
        mul(env, amount_local, price),
        pow10(env, USDC_DECIMALS),
    );
    let den = mul(env, pow10(env, local_dec), pow10(env, price_dec));
    ceil_div(env, num, den)
}

/// x * (1 + bps/10_000), rounded UP.
pub fn apply_bps_up(env: &Env, x: i128, bps: u32) -> i128 {
    ceil_div(env, mul(env, x, BPS + bps as i128), BPS)
}

/// Compounded yearly indexation: apply_bps_up once per year (ceil each step), years capped at 5.
pub fn index_amount(env: &Env, amount: i128, idx_bps: u32, years: u32) -> i128 {
    let mut a = amount;
    for _ in 0..years.min(MAX_INDEX_YEARS) {
        a = apply_bps_up(env, a, idx_bps);
    }
    a
}
