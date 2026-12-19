#![no_std]
//! Novo direct settlement contract.
//!
//! Foundation only: settlement rules are added test-first in phase 2,
//! sharing fixtures with the TypeScript domain preview (ADR-0016).

use soroban_sdk::{contract, contractimpl, Env};

/// Interface version exposed to off-chain adapters.
pub const INTERFACE_VERSION: u32 = 0;

#[contract]
pub struct SettlementContract;

#[contractimpl]
impl SettlementContract {
    /// Returns the interface version so adapters can refuse incompatible deployments.
    pub fn version(_env: Env) -> u32 {
        INTERFACE_VERSION
    }
}

#[cfg(test)]
mod test;
