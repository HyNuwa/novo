#![no_std]
//! Novo direct settlement contract.
//!
//! Local prototype: one pinned asset, immutable terms and single-use links.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, token, Address, Env, Vec};

/// Interface version exposed to off-chain adapters.
pub const INTERFACE_VERSION: u32 = 1;
const MAX_DIRECT_RECIPIENTS: u32 = 16;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    Invalid = 1,
    Missing = 2,
    Closed = 3,
    Expired = 4,
    PriceChanged = 5,
}

#[contracttype]
#[derive(Clone)]
pub enum Discount {
    None,
    /// Discounted price and exclusive cutoff in Unix seconds.
    Early(i128, u64),
}

#[contracttype]
#[derive(Clone)]
pub struct Terms {
    pub creator: Address,
    pub asset: Address,
    pub base: i128,
    pub early: Discount,
    pub expires: u64,
    pub recipients: Vec<(Address, u32)>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub payer: Address,
    pub price: i128,
    pub at: u64,
    /// Amounts in the same order as the frozen destinations.
    pub credits: Vec<i128>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum State {
    Open,
    Cancelled,
    Paid(Receipt),
}

#[contracttype]
#[derive(Clone)]
pub struct Link {
    pub terms: Terms,
    pub state: State,
}

#[contracttype]
enum Config {
    Asset,
    LastId,
}

fn allocate(env: &Env, terms: &Terms, price: i128) -> Result<Vec<i128>, Error> {
    let mut credits = Vec::new(env);
    let mut remainder = price;
    for (_, bps) in terms.recipients.iter() {
        let share = i128::from(bps);
        // Each weight was validated <= 10_000. Divide before multiplying so
        // even a full i128 price can be split without an overflowing product.
        let amount = (price / 10_000) * share + (price % 10_000) * share / 10_000;
        remainder -= amount;
        credits.push_back(amount);
    }
    credits.set(0, credits.get(0).ok_or(Error::Invalid)? + remainder);
    if credits.iter().any(|n| n <= 0) {
        return Err(Error::Invalid);
    }
    Ok(credits)
}

fn validate(env: &Env, terms: &Terms) -> Result<(), Error> {
    if terms.recipients.len() > MAX_DIRECT_RECIPIENTS {
        return Err(Error::Invalid);
    }
    let now = env.ledger().timestamp();
    let asset: Address = env.storage().instance().get(&Config::Asset).ok_or(Error::Missing)?;
    if terms.base <= 0 || terms.asset != asset || terms.expires <= now {
        return Err(Error::Invalid);
    }
    let mut remaining = 10_000u32;
    let mut seen = soroban_sdk::Map::new(env);
    for (address, bps) in terms.recipients.iter() {
        if bps == 0 || seen.contains_key(address.clone()) || address == env.current_contract_address() {
            return Err(Error::Invalid);
        }
        remaining = remaining.checked_sub(bps).ok_or(Error::Invalid)?;
        seen.set(address, true);
    }
    if remaining != 0 {
        return Err(Error::Invalid);
    }
    allocate(env, terms, terms.base)?;
    if let Discount::Early(amount, cutoff) = terms.early {
        if amount <= 0 || amount >= terms.base || cutoff <= now || cutoff >= terms.expires {
            return Err(Error::Invalid);
        }
        allocate(env, terms, amount)?;
    }
    Ok(())
}

fn open(env: &Env, id: u64) -> Result<Link, Error> {
    let link = SettlementContract::link(env.clone(), id)?;
    if link.state != State::Open {
        return Err(Error::Closed);
    }
    if env.ledger().timestamp() >= link.terms.expires {
        return Err(Error::Expired);
    }
    Ok(link)
}

#[contract]
pub struct SettlementContract;

#[contractimpl]
impl SettlementContract {
    pub fn __constructor(env: Env, asset: Address) {
        env.storage().instance().set(&Config::Asset, &asset);
        env.storage().instance().set(&Config::LastId, &0u64);
    }

    pub fn publish(env: Env, terms: Terms) -> Result<u64, Error> {
        terms.creator.require_auth();
        validate(&env, &terms)?;
        let storage = env.storage().instance();
        let last: u64 = storage.get(&Config::LastId).ok_or(Error::Missing)?;
        let id = last.checked_add(1).ok_or(Error::Invalid)?;
        if env.storage().persistent().has(&id) {
            return Err(Error::Closed);
        }
        storage.set(&Config::LastId, &id);
        env.storage().persistent().set(&id, &Link { terms, state: State::Open });
        Ok(id)
    }

    pub fn link(env: Env, id: u64) -> Result<Link, Error> {
        env.storage().persistent().get(&id).ok_or(Error::Missing)
    }

    pub fn cancel(env: Env, id: u64) -> Result<(), Error> {
        let mut link = open(&env, id)?;
        link.terms.creator.require_auth();
        link.state = State::Cancelled;
        env.storage().persistent().set(&id, &link);
        Ok(())
    }

    pub fn pay(env: Env, id: u64, payer: Address, authorized: i128) -> Result<Receipt, Error> {
        let mut link = open(&env, id)?;
        payer.require_auth();
        let terms = &link.terms;
        let at = env.ledger().timestamp();
        let price = match terms.early {
            Discount::Early(amount, cutoff) if at < cutoff => amount,
            _ => terms.base,
        };
        if price != authorized {
            return Err(Error::PriceChanged);
        }
        // Self-transfers cannot evidence a real credit.
        if terms.recipients.iter().any(|(to, _)| to == payer) {
            return Err(Error::Invalid);
        }
        let receipt = Receipt {
            payer: payer.clone(),
            price,
            at,
            credits: allocate(&env, terms, price)?,
        };
        link.state = State::Paid(receipt.clone());
        // An uncaught SAC failure rolls back both this marker and every prior leg.
        env.storage().persistent().set(&id, &link);
        let asset = token::Client::new(&env, &terms.asset);
        for ((to, _), amount) in terms.recipients.iter().zip(receipt.credits.iter()) {
            asset.transfer(&payer, &to, &amount);
        }
        Ok(receipt)
    }

    /// Returns the interface version so adapters can refuse incompatible deployments.
    pub fn version(_env: Env) -> u32 {
        INTERFACE_VERSION
    }
}

#[cfg(test)]
mod test;

#[cfg(test)]
mod cases;
