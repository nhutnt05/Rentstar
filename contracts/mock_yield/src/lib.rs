#![no_std]
//! MockYieldPool — implemented on Day 3 per docs/02_CONTRACTS_SPEC.md §6. Placeholder crate.
use soroban_sdk::{contract, contractimpl};

#[contract]
pub struct MockYieldPool;

#[contractimpl]
impl MockYieldPool {}
