extern crate std;

use crate::math::*;
use soroban_sdk::Env;
use std::string::String;

const VECTORS: &str = include_str!("../../../fixtures/math_vectors.json");

fn int(v: &serde_json::Value, k: &str) -> i128 {
    v[k].as_str()
        .unwrap_or_else(|| panic!("{k} must be a string"))
        .parse()
        .unwrap()
}
fn small(v: &serde_json::Value, k: &str) -> Option<u32> {
    v.get(k).map(|x| x.as_u64().unwrap() as u32)
}

#[test]
fn math_vectors_match_fixture() {
    let env = Env::default();
    let doc: serde_json::Value = serde_json::from_str(VECTORS).unwrap();
    let vectors = doc["vectors"].as_array().unwrap();
    assert!(vectors.len() >= 10);
    for v in vectors {
        let name: String = v["name"].as_str().unwrap().into();
        let (a, ld, p, pd) = (
            int(v, "amount_local"),
            small(v, "local_dec").unwrap(),
            int(v, "price"),
            small(v, "price_dec").unwrap(),
        );
        let got = match (small(v, "bps"), small(v, "years")) {
            (Some(b), Some(y)) => to_usdc(&env, index_amount(&env, a, b, y), ld, p, pd),
            (Some(b), None) => apply_bps_up(&env, to_usdc(&env, a, ld, p, pd), b),
            (None, None) => to_usdc(&env, a, ld, p, pd),
            (None, Some(_)) => panic!("{name}: years without bps"),
        };
        assert_eq!(got, int(v, "expected"), "vector {name}");
    }
}

#[test]
fn spec_clp_example() {
    // docs/02 §2: 450,000 CLP at 0.00105 USD/CLP -> 472.5 USDC.
    assert_eq!(
        to_usdc(&Env::default(), 450_000, 0, 105_000_000_000, 14),
        4_725_000_000
    );
}

#[test]
fn ceil_div_rounds_up_only_with_remainder() {
    let env = Env::default();
    assert_eq!(ceil_div(&env, 10, 5), 2);
    assert_eq!(ceil_div(&env, 11, 5), 3);
    assert_eq!(ceil_div(&env, 0, 5), 0);
    assert_eq!(ceil_div(&env, i128::MAX, 1), i128::MAX);
    assert_eq!(ceil_div(&env, i128::MAX, 2), i128::MAX / 2 + 1);
}

#[test]
fn bps_up_and_index() {
    let env = Env::default();
    assert_eq!(apply_bps_up(&env, 10_000, 800), 10_800);
    assert_eq!(apply_bps_up(&env, 1, 1), 2); // 1.0001 -> 2
    assert_eq!(apply_bps_up(&env, 5, 0), 5);
    assert_eq!(index_amount(&env, 10_000, 3113, 1), 13_113);
    assert_eq!(index_amount(&env, 10_000, 3113, 0), 10_000);
    assert_eq!(
        index_amount(&env, 10_000, 3113, 5),
        index_amount(&env, 10_000, 3113, 99)
    );
}

#[test]
fn pow10_limits() {
    let env = Env::default();
    assert_eq!(pow10(&env, 0), 1);
    assert_eq!(pow10(&env, 38), 10i128.pow(38));
}

// ----- MathOverflow (#18) -----

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn pow10_overflow() {
    pow10(&Env::default(), 39);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn to_usdc_overflow_beyond_budget() {
    // amount 1e20 * price 1e16 * 1e7 = 1e43 > i128::MAX
    to_usdc(&Env::default(), 10i128.pow(20), 0, 10i128.pow(16), 14);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn bps_up_overflow() {
    apply_bps_up(&Env::default(), i128::MAX / 2, 1);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn ceil_div_rejects_negative() {
    ceil_div(&Env::default(), -1, 2);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn ceil_div_rejects_zero_divisor() {
    ceil_div(&Env::default(), 1, 0);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn to_usdc_rejects_negative_price() {
    to_usdc(&Env::default(), 1, 0, -1, 14);
}
