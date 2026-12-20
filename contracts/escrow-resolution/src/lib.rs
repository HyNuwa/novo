#![no_std]
//! Novo protected dispute-resolution route for Trustless Work V2 multi-release escrows.
//!
//! Acts as the sole `dispute_resolver` on the pinned escrow. Requires the designated
//! independent resolver's authorization, directs client refunds straight to `client`,
//! distributes only the net team award across frozen destinations in one transaction,
//! and skips team transfers on a full refund.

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
pub trait TrustlessWorkResolution {
    fn resolve_dispute(
        env: Env,
        dispute_resolver: Address,
        trustless_work_address: Address,
        milestone_indices: Vec<u32>,
        distributions: Map<Address, i128>,
    );

    fn withdraw_remaining_funds(
        env: Env,
        dispute_resolver: Address,
        trustless_work_address: Address,
        distributions: Map<Address, i128>,
    );
}

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    InvalidConfig = 1,
    InvalidMilestone = 2,
    Closed = 3,
    InvalidAmounts = 4,
    AmountMismatch = 5,
    SmallAward = 6,
    Accounting = 7,
    Missing = 8,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneSplit {
    pub recipients: Vec<(Address, u32)>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ResolutionConfig {
    pub escrow: Address,
    pub asset: Address,
    pub trustless_work_fee: Address,
    pub client: Address,
    pub resolver: Address,
    pub splits: Vec<MilestoneSplit>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ResolutionReceipt {
    pub milestone_index: u32,
    pub client_gross: i128,
    pub team_gross: i128,
    pub team_net: i128,
    pub at: u64,
    pub credits: Vec<i128>,
}

#[contracttype]
enum DataKey {
    Config,
    Receipt(u32),
}

#[contractevent]
pub struct MilestoneResolved {
    #[topic]
    pub milestone_index: u32,
    pub client_gross: i128,
    pub team_gross: i128,
    pub team_net: i128,
    pub credits: Vec<i128>,
}

#[contractevent]
pub struct ExcessReturned {
    pub amount: i128,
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

fn validate_config(env: &Env, cfg: &ResolutionConfig) -> Result<(), Error> {
    let self_addr = env.current_contract_address();
    let core = [
        self_addr.clone(),
        cfg.escrow.clone(),
        cfg.asset.clone(),
        cfg.trustless_work_fee.clone(),
        cfg.client.clone(),
        cfg.resolver.clone(),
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
                || addr == cfg.resolver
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
pub struct EscrowResolutionRoute;

#[contractimpl]
impl EscrowResolutionRoute {
    pub fn __constructor(
        env: Env,
        escrow: Address,
        asset: Address,
        trustless_work_fee: Address,
        client: Address,
        resolver: Address,
        splits: Vec<MilestoneSplit>,
    ) {
        let cfg = ResolutionConfig {
            escrow,
            asset,
            trustless_work_fee,
            client,
            resolver,
            splits,
        };
        if let Err(err) = validate_config(&env, &cfg) {
            panic_with_error!(&env, err);
        }
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    pub fn resolve(
        env: Env,
        milestone_index: u32,
        client_gross: i128,
        team_gross: i128,
        expected_team_net: i128,
    ) -> Result<ResolutionReceipt, Error> {
        let cfg: ResolutionConfig = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::Missing)?;
        cfg.resolver.require_auth();

        let split = cfg
            .splits
            .get(milestone_index)
            .ok_or(Error::InvalidMilestone)?;
        let receipt_key = DataKey::Receipt(milestone_index);
        if env.storage().persistent().has(&receipt_key) {
            return Err(Error::Closed);
        }

        if client_gross < 0 || team_gross < 0 {
            return Err(Error::InvalidAmounts);
        }
        let total = client_gross
            .checked_add(team_gross)
            .ok_or(Error::InvalidAmounts)?;
        if total <= 0 {
            return Err(Error::InvalidAmounts);
        }
        let valid_expected = (team_gross == 0 && expected_team_net == 0)
            || (team_gross > 0 && expected_team_net > 0);
        if !valid_expected {
            return Err(Error::InvalidAmounts);
        }

        let self_addr = env.current_contract_address();
        let mut distributions: Map<Address, i128> = Map::new(&env);
        if client_gross > 0 {
            distributions.set(cfg.client.clone(), client_gross);
        }
        if team_gross > 0 {
            distributions.set(self_addr.clone(), team_gross);
        }

        let token = token::Client::new(&env, &cfg.asset);
        let before = token.balance(&self_addr);

        let escrow = EscrowClient::new(&env, &cfg.escrow);
        escrow.resolve_dispute(
            &self_addr,
            &cfg.trustless_work_fee,
            &vec![&env, milestone_index],
            &distributions,
        );

        let after_resolve = token.balance(&self_addr);
        let received = after_resolve.checked_sub(before).ok_or(Error::Accounting)?;
        if received != expected_team_net {
            return Err(Error::AmountMismatch);
        }

        let credits = if team_gross == 0 {
            Vec::new(&env)
        } else {
            let parts = allocate(&env, &split, received)?;
            for ((to, _), amount) in split.recipients.iter().zip(parts.iter()) {
                token.transfer(&self_addr, &to, &amount);
            }
            parts
        };

        if token.balance(&self_addr) != before {
            return Err(Error::Accounting);
        }

        let receipt = ResolutionReceipt {
            milestone_index,
            client_gross,
            team_gross,
            team_net: received,
            at: env.ledger().timestamp(),
            credits: credits.clone(),
        };
        env.storage().persistent().set(&receipt_key, &receipt);
        MilestoneResolved {
            milestone_index,
            client_gross,
            team_gross,
            team_net: received,
            credits,
        }
        .publish(&env);
        Ok(receipt)
    }

    pub fn withdraw_excess(env: Env, amount: i128) -> Result<(), Error> {
        let cfg: ResolutionConfig = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::Missing)?;
        cfg.resolver.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmounts);
        }
        let self_addr = env.current_contract_address();
        let mut distributions: Map<Address, i128> = Map::new(&env);
        distributions.set(cfg.client, amount);
        EscrowClient::new(&env, &cfg.escrow).withdraw_remaining_funds(
            &self_addr,
            &cfg.trustless_work_fee,
            &distributions,
        );
        ExcessReturned { amount }.publish(&env);
        Ok(())
    }

    pub fn config(env: Env) -> Result<ResolutionConfig, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::Missing)
    }

    pub fn receipt(env: Env, milestone_index: u32) -> Result<ResolutionReceipt, Error> {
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
