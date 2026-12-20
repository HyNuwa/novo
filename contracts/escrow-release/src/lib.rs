#![no_std]
//! Novo protected milestone release route for Trustless Work V2 multi-release escrows.
//!
//! Acts as both sole `release_signer` and milestone `receiver` on the pinned escrow.
//! Requires explicit client authorization per milestone release, enforces an exact
//! expected-net amount, splits received funds atomically across frozen destinations,
//! and refuses to leave any residual from the settled milestone.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token, vec, Address, Env, Map, Vec,
};

/// Interface version exposed to off-chain adapters.
pub const INTERFACE_VERSION: u32 = 1;
const MIN_MILESTONES: u32 = 2;
const MAX_MILESTONES: u32 = 16;
const MAX_RECIPIENTS: u32 = 16;

#[contractclient(name = "EscrowClient")]
#[allow(dead_code)]
pub trait TrustlessWorkRelease {
    fn release_funds(
        env: Env,
        release_signer: Address,
        trustless_work_address: Address,
        milestone_indices: Vec<u32>,
    );
}

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    InvalidConfig = 1,
    InvalidMilestone = 2,
    Closed = 3,
    AmountMismatch = 4,
    SmallAward = 5,
    Accounting = 6,
    Missing = 7,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneSplit {
    pub recipients: Vec<(Address, u32)>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RouteConfig {
    pub escrow: Address,
    pub asset: Address,
    pub trustless_work_fee: Address,
    pub client: Address,
    pub splits: Vec<MilestoneSplit>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReleaseReceipt {
    pub milestone_index: u32,
    pub net_amount: i128,
    pub at: u64,
    pub credits: Vec<i128>,
}

#[contracttype]
enum DataKey {
    Config,
    Receipt(u32),
}

#[contractevent]
pub struct MilestoneReleased {
    #[topic]
    pub milestone_index: u32,
    pub net_amount: i128,
    pub credits: Vec<i128>,
}

fn allocate(env: &Env, split: &MilestoneSplit, amount: i128) -> Result<Vec<i128>, Error> {
    if amount <= 0 {
        return Err(Error::AmountMismatch);
    }
    let mut credits = Vec::new(env);
    let mut remainder = amount;
    for (_, bps) in split.recipients.iter() {
        let share = i128::from(bps);
        // Each weight is validated <= 10_000. Divide before multiplying so even
        // a full i128 award splits without overflowing intermediate products.
        let part = (amount / 10_000) * share + (amount % 10_000) * share / 10_000;
        remainder -= part;
        credits.push_back(part);
    }
    let first = credits.get(0).ok_or(Error::InvalidConfig)?;
    credits.set(0, first + remainder);
    if credits.iter().any(|n| n <= 0) {
        return Err(Error::SmallAward);
    }
    Ok(credits)
}

fn validate_config(env: &Env, cfg: &RouteConfig) -> Result<(), Error> {
    let self_addr = env.current_contract_address();
    let core = [
        self_addr.clone(),
        cfg.escrow.clone(),
        cfg.asset.clone(),
        cfg.trustless_work_fee.clone(),
        cfg.client.clone(),
    ];
    for i in 0..core.len() {
        for j in (i + 1)..core.len() {
            if core[i] == core[j] {
                return Err(Error::InvalidConfig);
            }
        }
    }

    let milestone_count = cfg.splits.len();
    if !(MIN_MILESTONES..=MAX_MILESTONES).contains(&milestone_count) {
        return Err(Error::InvalidConfig);
    }

    for split in cfg.splits.iter() {
        let count = split.recipients.len();
        if count == 0 || count > MAX_RECIPIENTS {
            return Err(Error::InvalidConfig);
        }
        let mut remaining = 10_000u32;
        let mut seen: Map<Address, bool> = Map::new(env);
        for (addr, bps) in split.recipients.iter() {
            if bps == 0
                || seen.contains_key(addr.clone())
                || addr == self_addr
                || addr == cfg.escrow
                || addr == cfg.asset
                || addr == cfg.trustless_work_fee
                || addr == cfg.client
            {
                return Err(Error::InvalidConfig);
            }
            remaining = remaining.checked_sub(bps).ok_or(Error::InvalidConfig)?;
            seen.set(addr, true);
        }
        if remaining != 0 {
            return Err(Error::InvalidConfig);
        }
    }
    Ok(())
}

#[contract]
pub struct EscrowReleaseRoute;

#[contractimpl]
impl EscrowReleaseRoute {
    pub fn __constructor(
        env: Env,
        escrow: Address,
        asset: Address,
        trustless_work_fee: Address,
        client: Address,
        splits: Vec<MilestoneSplit>,
    ) {
        let cfg = RouteConfig {
            escrow,
            asset,
            trustless_work_fee,
            client,
            splits,
        };
        if let Err(err) = validate_config(&env, &cfg) {
            panic_with_error!(&env, err);
        }
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    pub fn release(
        env: Env,
        milestone_index: u32,
        expected_net: i128,
    ) -> Result<ReleaseReceipt, Error> {
        let cfg: RouteConfig = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::Missing)?;
        cfg.client.require_auth();

        if expected_net <= 0 {
            return Err(Error::AmountMismatch);
        }
        let split = cfg
            .splits
            .get(milestone_index)
            .ok_or(Error::InvalidMilestone)?;
        let receipt_key = DataKey::Receipt(milestone_index);
        if env.storage().persistent().has(&receipt_key) {
            return Err(Error::Closed);
        }

        let self_addr = env.current_contract_address();
        let token = token::Client::new(&env, &cfg.asset);
        let before = token.balance(&self_addr);

        let escrow = EscrowClient::new(&env, &cfg.escrow);
        escrow.release_funds(
            &self_addr,
            &cfg.trustless_work_fee,
            &vec![&env, milestone_index],
        );

        let after_release = token.balance(&self_addr);
        let received = after_release.checked_sub(before).ok_or(Error::Accounting)?;
        if received <= 0 || received != expected_net {
            return Err(Error::AmountMismatch);
        }

        let credits = allocate(&env, &split, received)?;
        for ((to, _), amount) in split.recipients.iter().zip(credits.iter()) {
            token.transfer(&self_addr, &to, &amount);
        }

        if token.balance(&self_addr) != before {
            return Err(Error::Accounting);
        }

        let receipt = ReleaseReceipt {
            milestone_index,
            net_amount: received,
            at: env.ledger().timestamp(),
            credits: credits.clone(),
        };
        env.storage().persistent().set(&receipt_key, &receipt);
        MilestoneReleased {
            milestone_index,
            net_amount: received,
            credits,
        }
        .publish(&env);
        Ok(receipt)
    }

    pub fn config(env: Env) -> Result<RouteConfig, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::Missing)
    }

    pub fn receipt(env: Env, milestone_index: u32) -> Result<ReleaseReceipt, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Receipt(milestone_index))
            .ok_or(Error::Missing)
    }

    pub fn version(_env: Env) -> u32 {
        INTERFACE_VERSION
    }
}

#[cfg(test)]
mod test;
