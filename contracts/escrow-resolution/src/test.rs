#![cfg(test)]

use super::*;
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    Address, Env, IntoVal, Map, Vec,
};

#[contracttype]
enum TokenKey {
    Balance(Address),
    Blocked(Address),
}

#[contract]
pub struct TestToken;

#[contractimpl]
impl TestToken {
    pub fn mint(env: Env, to: Address, amount: i128) {
        let key = TokenKey::Balance(to);
        let cur: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        env.storage().persistent().set(&key, &(cur + amount));
    }

    pub fn set_blocked(env: Env, who: Address, blocked: bool) {
        env.storage()
            .persistent()
            .set(&TokenKey::Blocked(who), &blocked);
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&TokenKey::Balance(id))
            .unwrap_or(0)
    }

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        if amount < 0 {
            panic!("negative transfer");
        }
        let blocked: bool = env
            .storage()
            .persistent()
            .get(&TokenKey::Blocked(to.clone()))
            .unwrap_or(false);
        if blocked {
            panic!("recipient blocked");
        }
        let fk = TokenKey::Balance(from);
        let tk = TokenKey::Balance(to);
        let fb: i128 = env.storage().persistent().get(&fk).unwrap_or(0);
        if fb < amount {
            panic!("insufficient balance");
        }
        let tb: i128 = env.storage().persistent().get(&tk).unwrap_or(0);
        env.storage().persistent().set(&fk, &(fb - amount));
        env.storage().persistent().set(&tk, &(tb + amount));
    }
}

#[contracttype]
enum EscrowKey {
    Asset,
    Resolver,
    FeeBps,
    AllTerminal,
    Amount(u32),
    Resolved(u32),
}

#[contract]
pub struct MockEscrow;

#[contractimpl]
impl MockEscrow {
    pub fn __constructor(
        env: Env,
        asset: Address,
        resolver: Address,
        fee_bps: u32,
        amounts: Vec<i128>,
    ) {
        env.storage().instance().set(&EscrowKey::Asset, &asset);
        env.storage()
            .instance()
            .set(&EscrowKey::Resolver, &resolver);
        env.storage().instance().set(&EscrowKey::FeeBps, &fee_bps);
        env.storage().instance().set(&EscrowKey::AllTerminal, &false);
        for (idx, amt) in amounts.iter().enumerate() {
            env.storage()
                .persistent()
                .set(&EscrowKey::Amount(idx as u32), &amt);
        }
    }

    pub fn set_all_terminal(env: Env, done: bool) {
        env.storage().instance().set(&EscrowKey::AllTerminal, &done);
    }

    pub fn is_resolved(env: Env, idx: u32) -> bool {
        env.storage()
            .persistent()
            .get(&EscrowKey::Resolved(idx))
            .unwrap_or(false)
    }

    pub fn resolve_dispute(
        env: Env,
        dispute_resolver: Address,
        trustless_work_address: Address,
        milestone_indices: Vec<u32>,
        distributions: Map<Address, i128>,
    ) {
        dispute_resolver.require_auth();
        let expected: Address = env.storage().instance().get(&EscrowKey::Resolver).unwrap();
        if dispute_resolver != expected {
            panic!("unauthorized resolver");
        }
        let asset: Address = env.storage().instance().get(&EscrowKey::Asset).unwrap();
        let fee_bps: u32 = env.storage().instance().get(&EscrowKey::FeeBps).unwrap();
        let tok = token::Client::new(&env, &asset);
        let self_addr = env.current_contract_address();

        let mut gross_expected = 0i128;
        for idx in milestone_indices.iter() {
            let key = EscrowKey::Resolved(idx);
            if env.storage().persistent().has(&key) {
                panic!("already resolved");
            }
            let amt: i128 = env
                .storage()
                .persistent()
                .get(&EscrowKey::Amount(idx))
                .expect("missing milestone");
            gross_expected += amt;
            env.storage().persistent().set(&key, &true);
        }

        let mut dist_sum = 0i128;
        for (to, gross) in distributions.iter() {
            if gross <= 0 {
                panic!("non-positive distribution");
            }
            dist_sum += gross;
            let fee = gross * i128::from(fee_bps) / 10_000;
            let net = gross - fee;
            if fee > 0 {
                tok.transfer(&self_addr, &trustless_work_address, &fee);
            }
            tok.transfer(&self_addr, &to, &net);
        }
        if dist_sum != gross_expected {
            panic!("distribution mismatch");
        }
    }

    pub fn withdraw_remaining_funds(
        env: Env,
        dispute_resolver: Address,
        trustless_work_address: Address,
        distributions: Map<Address, i128>,
    ) {
        dispute_resolver.require_auth();
        let expected: Address = env.storage().instance().get(&EscrowKey::Resolver).unwrap();
        if dispute_resolver != expected {
            panic!("unauthorized resolver");
        }
        let done: bool = env
            .storage()
            .instance()
            .get(&EscrowKey::AllTerminal)
            .unwrap_or(false);
        if !done {
            panic!("escrow not fully processed");
        }
        let asset: Address = env.storage().instance().get(&EscrowKey::Asset).unwrap();
        let fee_bps: u32 = env.storage().instance().get(&EscrowKey::FeeBps).unwrap();
        let tok = token::Client::new(&env, &asset);
        let self_addr = env.current_contract_address();
        for (to, gross) in distributions.iter() {
            if gross <= 0 {
                panic!("non-positive distribution");
            }
            let fee = gross * i128::from(fee_bps) / 10_000;
            let net = gross - fee;
            if fee > 0 {
                tok.transfer(&self_addr, &trustless_work_address, &fee);
            }
            tok.transfer(&self_addr, &to, &net);
        }
    }
}

struct Fixture {
    env: Env,
    asset: Address,
    escrow: Address,
    route: Address,
    fee: Address,
    client: Address,
    resolver: Address,
    r1: Address,
    r2: Address,
}

impl Fixture {
    fn new(fee_bps: u32, amounts: &[i128]) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_700_000_000);
        let asset = env.register(TestToken, ());
        let fee = Address::generate(&env);
        let client = Address::generate(&env);
        let resolver = Address::generate(&env);
        let r1 = Address::generate(&env);
        let r2 = Address::generate(&env);
        let escrow_id = Address::generate(&env);
        let splits = vec![
            &env,
            MilestoneSplit {
                recipients: vec![&env, (r1.clone(), 7000u32), (r2.clone(), 3000u32)],
            },
            MilestoneSplit {
                recipients: vec![&env, (r1.clone(), 6000u32), (r2.clone(), 4000u32)],
            },
        ];
        let route = env.register(
            EscrowResolutionRoute,
            (
                escrow_id.clone(),
                asset.clone(),
                fee.clone(),
                client.clone(),
                resolver.clone(),
                splits,
            ),
        );
        let mut amt_vec = Vec::new(&env);
        for a in amounts {
            amt_vec.push_back(*a);
        }
        env.register_at(
            &escrow_id,
            MockEscrow,
            (asset.clone(), route.clone(), fee_bps, amt_vec),
        );
        let total: i128 = amounts.iter().sum();
        TestTokenClient::new(&env, &asset).mint(&escrow_id, &total);
        Self {
            env,
            asset,
            escrow: escrow_id,
            route,
            fee,
            client,
            resolver,
            r1,
            r2,
        }
    }

    fn route_client(&self) -> EscrowResolutionRouteClient<'_> {
        EscrowResolutionRouteClient::new(&self.env, &self.route)
    }

    fn escrow_client(&self) -> MockEscrowClient<'_> {
        MockEscrowClient::new(&self.env, &self.escrow)
    }

    fn balance(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.asset).balance(who)
    }
}

#[test]
fn resolve_partial_refund_60_40_matches_spec_and_preserves_unrelated_balance() {
    let f = Fixture::new(30, &[40_000_000, 60_000_000]);
    TestTokenClient::new(&f.env, &f.asset).mint(&f.route, &3_000_000);

    let rc = f.route_client();
    assert_eq!(rc.version(), 1);
    let receipt = rc.resolve(&1, &15_000_000, &45_000_000, &44_865_000);
    assert_eq!(receipt.milestone_index, 1);
    assert_eq!(receipt.client_gross, 15_000_000);
    assert_eq!(receipt.team_gross, 45_000_000);
    assert_eq!(receipt.team_net, 44_865_000);
    assert_eq!(receipt.credits, vec![&f.env, 26_919_000, 17_946_000]);
    assert_eq!(rc.receipt(&1), receipt);

    assert_eq!(f.balance(&f.escrow), 40_000_000);
    assert_eq!(f.balance(&f.client), 14_955_000);
    assert_eq!(f.balance(&f.r1), 26_919_000);
    assert_eq!(f.balance(&f.r2), 17_946_000);
    assert_eq!(f.balance(&f.fee), 180_000);
    assert_eq!(f.balance(&f.route), 3_000_000);
    assert!(!f.escrow_client().is_resolved(&0));
    assert!(f.escrow_client().is_resolved(&1));
}

#[test]
fn resolve_full_refund_skips_team_transfers() {
    let f = Fixture::new(30, &[40_000_000, 60_000_000]);
    let receipt = f.route_client().resolve(&1, &60_000_000, &0, &0);
    assert!(receipt.credits.is_empty());
    assert_eq!(receipt.team_net, 0);
    assert_eq!(f.balance(&f.client), 59_820_000);
    assert_eq!(f.balance(&f.fee), 180_000);
    assert_eq!(f.balance(&f.r1), 0);
    assert_eq!(f.balance(&f.r2), 0);
    assert_eq!(f.balance(&f.route), 0);
    assert!(f.escrow_client().is_resolved(&1));
}

#[test]
fn unauthorized_caller_rejected_and_resolver_authorized() {
    let f = Fixture::new(30, &[40_000_000, 60_000_000]);
    f.env.set_auths(&[]);
    let args: Vec<soroban_sdk::Val> =
        (1u32, 15_000_000i128, 45_000_000i128, 44_865_000i128).into_val(&f.env);

    f.env.mock_auths(&[MockAuth {
        address: &f.client,
        invoke: &MockAuthInvoke {
            contract: &f.route,
            fn_name: "resolve",
            args: args.clone(),
            sub_invokes: &[],
        },
    }]);
    assert!(f
        .route_client()
        .try_resolve(&1, &15_000_000, &45_000_000, &44_865_000)
        .is_err());
    assert!(!f.escrow_client().is_resolved(&1));

    f.env.mock_auths(&[MockAuth {
        address: &f.resolver,
        invoke: &MockAuthInvoke {
            contract: &f.route,
            fn_name: "resolve",
            args,
            sub_invokes: &[],
        },
    }]);
    let receipt = f
        .route_client()
        .resolve(&1, &15_000_000, &45_000_000, &44_865_000);
    assert_eq!(receipt.team_net, 44_865_000);
    assert!(f.escrow_client().is_resolved(&1));
}

#[test]
fn invalid_amounts_mismatch_and_replay_rejected() {
    let f = Fixture::new(30, &[40_000_000, 60_000_000]);
    let rc = f.route_client();

    assert_eq!(
        rc.try_resolve(&2, &100, &0, &0),
        Err(Ok(Error::InvalidMilestone))
    );
    assert_eq!(
        rc.try_resolve(&1, &-1, &45_000_000, &44_865_000),
        Err(Ok(Error::InvalidAmounts))
    );
    assert_eq!(
        rc.try_resolve(&1, &0, &0, &0),
        Err(Ok(Error::InvalidAmounts))
    );
    assert_eq!(
        rc.try_resolve(&1, &60_000_000, &0, &1),
        Err(Ok(Error::InvalidAmounts))
    );
    assert_eq!(
        rc.try_resolve(&1, &15_000_000, &45_000_000, &44_865_001),
        Err(Ok(Error::AmountMismatch))
    );
    assert_eq!(f.balance(&f.escrow), 100_000_000);
    assert_eq!(f.balance(&f.client), 0);
    assert!(!f.escrow_client().is_resolved(&1));

    assert!(rc
        .try_resolve(&1, &15_000_000, &45_000_000, &44_865_000)
        .is_ok());
    assert_eq!(
        rc.try_resolve(&1, &15_000_000, &45_000_000, &44_865_000),
        Err(Ok(Error::Closed))
    );
}

#[test]
fn small_award_and_failing_second_transfer_roll_back_client_and_escrow() {
    let f_small = Fixture::new(0, &[10, 100]);
    assert_eq!(
        f_small.route_client().try_resolve(&0, &8, &2, &2),
        Err(Ok(Error::SmallAward))
    );
    assert_eq!(f_small.balance(&f_small.escrow), 110);
    assert_eq!(f_small.balance(&f_small.client), 0);
    assert_eq!(f_small.balance(&f_small.r1), 0);
    assert!(!f_small.escrow_client().is_resolved(&0));

    let f_fail = Fixture::new(30, &[40_000_000, 60_000_000]);
    TestTokenClient::new(&f_fail.env, &f_fail.asset).set_blocked(&f_fail.r2, &true);
    assert!(f_fail
        .route_client()
        .try_resolve(&1, &15_000_000, &45_000_000, &44_865_000)
        .is_err());
    assert_eq!(f_fail.balance(&f_fail.escrow), 100_000_000);
    assert_eq!(f_fail.balance(&f_fail.client), 0);
    assert_eq!(f_fail.balance(&f_fail.fee), 0);
    assert_eq!(f_fail.balance(&f_fail.r1), 0);
    assert_eq!(f_fail.balance(&f_fail.r2), 0);
    assert_eq!(f_fail.balance(&f_fail.route), 0);
    assert!(!f_fail.escrow_client().is_resolved(&1));
}

#[test]
fn withdraw_excess_requires_resolver_and_terminal_escrow() {
    let f = Fixture::new(30, &[40_000_000, 60_000_000]);
    TestTokenClient::new(&f.env, &f.asset).mint(&f.escrow, &5_000_000);
    let rc = f.route_client();

    assert_eq!(rc.try_withdraw_excess(&0), Err(Ok(Error::InvalidAmounts)));
    // Escrow rejects withdrawal while milestones are still open.
    assert!(rc.try_withdraw_excess(&5_000_000).is_err());

    f.escrow_client().set_all_terminal(&true);
    f.env.set_auths(&[]);
    let args: Vec<soroban_sdk::Val> = (5_000_000i128,).into_val(&f.env);
    f.env.mock_auths(&[MockAuth {
        address: &f.client,
        invoke: &MockAuthInvoke {
            contract: &f.route,
            fn_name: "withdraw_excess",
            args: args.clone(),
            sub_invokes: &[],
        },
    }]);
    assert!(rc.try_withdraw_excess(&5_000_000).is_err());

    f.env.mock_auths(&[MockAuth {
        address: &f.resolver,
        invoke: &MockAuthInvoke {
            contract: &f.route,
            fn_name: "withdraw_excess",
            args,
            sub_invokes: &[],
        },
    }]);
    assert!(rc.try_withdraw_excess(&5_000_000).is_ok());
    assert_eq!(f.balance(&f.client), 4_985_000);
    assert_eq!(f.balance(&f.fee), 15_000);
    assert_eq!(f.balance(&f.r1), 0);
    assert_eq!(f.balance(&f.route), 0);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_resolver_equal_to_client() {
    let env = Env::default();
    let escrow = Address::generate(&env);
    let asset = Address::generate(&env);
    let fee = Address::generate(&env);
    let client = Address::generate(&env);
    let r1 = Address::generate(&env);
    let splits = vec![
        &env,
        MilestoneSplit {
            recipients: vec![&env, (r1.clone(), 10_000u32)],
        },
        MilestoneSplit {
            recipients: vec![&env, (r1, 10_000u32)],
        },
    ];
    env.register(
        EscrowResolutionRoute,
        (escrow, asset, fee, client.clone(), client, splits),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_resolver_in_recipients() {
    let env = Env::default();
    let escrow = Address::generate(&env);
    let asset = Address::generate(&env);
    let fee = Address::generate(&env);
    let client = Address::generate(&env);
    let resolver = Address::generate(&env);
    let r1 = Address::generate(&env);
    let splits = vec![
        &env,
        MilestoneSplit {
            recipients: vec![&env, (r1.clone(), 5000u32), (resolver.clone(), 5000u32)],
        },
        MilestoneSplit {
            recipients: vec![&env, (r1, 10_000u32)],
        },
    ];
    env.register(
        EscrowResolutionRoute,
        (escrow, asset, fee, client, resolver, splits),
    );
}

#[test]
fn config_getter_exposes_immutable_resolution_terms() {
    let f = Fixture::new(30, &[40_000_000, 60_000_000]);
    let cfg = f.route_client().config();
    assert_eq!(cfg.escrow, f.escrow);
    assert_eq!(cfg.asset, f.asset);
    assert_eq!(cfg.trustless_work_fee, f.fee);
    assert_eq!(cfg.client, f.client);
    assert_eq!(cfg.resolver, f.resolver);
    assert_eq!(cfg.splits.len(), 2);
}
