#![cfg(test)]

use super::*;
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    Address, Env, IntoVal, Vec,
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
    ReleaseSigner,
    FeeBps,
    Amount(u32),
    Released(u32),
}

#[contract]
pub struct MockEscrow;

#[contractimpl]
impl MockEscrow {
    pub fn __constructor(
        env: Env,
        asset: Address,
        release_signer: Address,
        fee_bps: u32,
        amounts: Vec<i128>,
    ) {
        env.storage().instance().set(&EscrowKey::Asset, &asset);
        env.storage()
            .instance()
            .set(&EscrowKey::ReleaseSigner, &release_signer);
        env.storage().instance().set(&EscrowKey::FeeBps, &fee_bps);
        for (idx, amt) in amounts.iter().enumerate() {
            env.storage()
                .persistent()
                .set(&EscrowKey::Amount(idx as u32), &amt);
        }
    }

    pub fn is_released(env: Env, idx: u32) -> bool {
        env.storage()
            .persistent()
            .get(&EscrowKey::Released(idx))
            .unwrap_or(false)
    }

    pub fn release_funds(
        env: Env,
        release_signer: Address,
        trustless_work_address: Address,
        milestone_indices: Vec<u32>,
    ) {
        release_signer.require_auth();
        let expected_signer: Address = env
            .storage()
            .instance()
            .get(&EscrowKey::ReleaseSigner)
            .unwrap();
        if release_signer != expected_signer {
            panic!("unauthorized release signer");
        }
        let asset: Address = env.storage().instance().get(&EscrowKey::Asset).unwrap();
        let fee_bps: u32 = env.storage().instance().get(&EscrowKey::FeeBps).unwrap();
        let tok = token::Client::new(&env, &asset);
        let self_addr = env.current_contract_address();
        for idx in milestone_indices.iter() {
            let rel_key = EscrowKey::Released(idx);
            if env.storage().persistent().has(&rel_key) {
                panic!("already released");
            }
            let gross: i128 = env
                .storage()
                .persistent()
                .get(&EscrowKey::Amount(idx))
                .expect("missing milestone");
            let fee = gross * i128::from(fee_bps) / 10_000;
            let net = gross - fee;
            env.storage().persistent().set(&rel_key, &true);
            if fee > 0 {
                tok.transfer(&self_addr, &trustless_work_address, &fee);
            }
            tok.transfer(&self_addr, &release_signer, &net);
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
    r1: Address,
    r2: Address,
}

impl Fixture {
    fn new(use_sac: bool, fee_bps: u32, amounts: &[i128], split0: Vec<(Address, u32)>) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_700_000_000);
        let admin = Address::generate(&env);
        let asset = if use_sac {
            env.register_stellar_asset_contract_v2(admin).address()
        } else {
            env.register(TestToken, ())
        };
        let fee = Address::generate(&env);
        let client = Address::generate(&env);
        let r1 = Address::generate(&env);
        let r2 = Address::generate(&env);

        let escrow_id = Address::generate(&env);
        let s0 = if split0.is_empty() {
            vec![&env, (r1.clone(), 7000u32), (r2.clone(), 3000u32)]
        } else {
            split0
        };
        let s1 = vec![&env, (r1.clone(), 6000u32), (r2.clone(), 4000u32)];
        let splits = vec![
            &env,
            MilestoneSplit { recipients: s0 },
            MilestoneSplit { recipients: s1 },
        ];
        let route = env.register(
            EscrowReleaseRoute,
            (
                escrow_id.clone(),
                asset.clone(),
                fee.clone(),
                client.clone(),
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
        if use_sac {
            token::StellarAssetClient::new(&env, &asset).mint(&escrow_id, &total);
        } else {
            TestTokenClient::new(&env, &asset).mint(&escrow_id, &total);
        }
        Self {
            env,
            asset,
            escrow: escrow_id,
            route,
            fee,
            client,
            r1,
            r2,
        }
    }

    fn route_client(&self) -> EscrowReleaseRouteClient<'_> {
        EscrowReleaseRouteClient::new(&self.env, &self.route)
    }

    fn escrow_client(&self) -> MockEscrowClient<'_> {
        MockEscrowClient::new(&self.env, &self.escrow)
    }

    fn balance(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.asset).balance(who)
    }
}

#[test]
fn release_70_30_with_fee_preserves_unrelated_balance() {
    let f = Fixture::new(false, 30, &[40_000_000, 60_000_000], Vec::new(&Env::default()));
    TestTokenClient::new(&f.env, &f.asset).mint(&f.route, &5_000_000);

    let rc = f.route_client();
    assert_eq!(rc.version(), 1);
    let receipt = rc.release(&0, &39_880_000);
    assert_eq!(receipt.milestone_index, 0);
    assert_eq!(receipt.net_amount, 39_880_000);
    assert_eq!(receipt.credits, vec![&f.env, 27_916_000, 11_964_000]);
    assert_eq!(rc.receipt(&0), receipt);

    assert_eq!(f.balance(&f.escrow), 60_000_000);
    assert_eq!(f.balance(&f.fee), 120_000);
    assert_eq!(f.balance(&f.r1), 27_916_000);
    assert_eq!(f.balance(&f.r2), 11_964_000);
    assert_eq!(f.balance(&f.route), 5_000_000);
    assert!(f.escrow_client().is_released(&0));
    assert!(!f.escrow_client().is_released(&1));
}

#[test]
fn release_assigns_remainder_to_first_recipient() {
    let env = Env::default();
    env.mock_all_auths();
    let r1 = Address::generate(&env);
    let r2 = Address::generate(&env);
    let r3 = Address::generate(&env);
    let fee = Address::generate(&env);
    let client = Address::generate(&env);
    let escrow_id = Address::generate(&env);
    let asset = env.register(TestToken, ());
    let splits = vec![
        &env,
        MilestoneSplit {
            recipients: vec![
                &env,
                (r1.clone(), 3334u32),
                (r2.clone(), 3333u32),
                (r3.clone(), 3333u32),
            ],
        },
        MilestoneSplit {
            recipients: vec![&env, (r1.clone(), 10_000u32)],
        },
    ];
    let route = env.register(
        EscrowReleaseRoute,
        (escrow_id.clone(), asset.clone(), fee.clone(), client, splits),
    );
    env.register_at(
        &escrow_id,
        MockEscrow,
        (asset.clone(), route.clone(), 0u32, vec![&env, 10_001i128, 5_000i128]),
    );
    TestTokenClient::new(&env, &asset).mint(&escrow_id, &15_001);

    let receipt = EscrowReleaseRouteClient::new(&env, &route).release(&0, &10_001);
    let c0 = 10_001i128 * 3334 / 10_000;
    let c1 = 10_001i128 * 3333 / 10_000;
    let c2 = 10_001i128 * 3333 / 10_000;
    let rem = 10_001i128 - (c0 + c1 + c2);
    assert_eq!(receipt.credits, vec![&env, c0 + rem, c1, c2]);
    let tok = token::Client::new(&env, &asset);
    assert_eq!(tok.balance(&r1) + tok.balance(&r2) + tok.balance(&r3), 10_001);
    assert_eq!(tok.balance(&route), 0);
}

#[test]
fn unauthorized_caller_rejected_and_client_authorized() {
    let f = Fixture::new(false, 30, &[40_000_000, 60_000_000], Vec::new(&Env::default()));
    let stranger = Address::generate(&f.env);

    f.env.set_auths(&[]);
    let args: Vec<soroban_sdk::Val> = (0u32, 39_880_000i128).into_val(&f.env);
    f.env.mock_auths(&[MockAuth {
        address: &stranger,
        invoke: &MockAuthInvoke {
            contract: &f.route,
            fn_name: "release",
            args: args.clone(),
            sub_invokes: &[],
        },
    }]);
    assert!(f.route_client().try_release(&0, &39_880_000).is_err());
    assert!(!f.escrow_client().is_released(&0));

    f.env.mock_auths(&[MockAuth {
        address: &f.client,
        invoke: &MockAuthInvoke {
            contract: &f.route,
            fn_name: "release",
            args,
            sub_invokes: &[],
        },
    }]);
    let receipt = f.route_client().release(&0, &39_880_000);
    assert_eq!(receipt.net_amount, 39_880_000);
    assert!(f.escrow_client().is_released(&0));
}

#[test]
fn mismatch_duplicate_and_oob_rejected_with_rollback() {
    let f = Fixture::new(false, 30, &[40_000_000, 60_000_000], Vec::new(&Env::default()));
    let rc = f.route_client();

    assert_eq!(rc.try_release(&0, &0), Err(Ok(Error::AmountMismatch)));
    assert_eq!(rc.try_release(&2, &100), Err(Ok(Error::InvalidMilestone)));
    assert_eq!(
        rc.try_release(&0, &39_880_001),
        Err(Ok(Error::AmountMismatch))
    );
    assert_eq!(f.balance(&f.escrow), 100_000_000);
    assert_eq!(f.balance(&f.fee), 0);
    assert_eq!(f.balance(&f.r1), 0);
    assert!(!f.escrow_client().is_released(&0));

    assert!(rc.try_release(&0, &39_880_000).is_ok());
    assert_eq!(rc.try_release(&0, &39_880_000), Err(Ok(Error::Closed)));
}

#[test]
fn small_award_and_failing_second_transfer_roll_back_all() {
    let f_small = Fixture::new(false, 0, &[3, 100], Vec::new(&Env::default()));
    assert_eq!(
        f_small.route_client().try_release(&0, &3),
        Err(Ok(Error::SmallAward))
    );
    assert_eq!(f_small.balance(&f_small.escrow), 103);
    assert_eq!(f_small.balance(&f_small.r1), 0);
    assert!(!f_small.escrow_client().is_released(&0));

    let f_fail = Fixture::new(false, 30, &[40_000_000, 60_000_000], Vec::new(&Env::default()));
    TestTokenClient::new(&f_fail.env, &f_fail.asset).set_blocked(&f_fail.r2, &true);
    assert!(f_fail.route_client().try_release(&0, &39_880_000).is_err());
    assert_eq!(f_fail.balance(&f_fail.escrow), 100_000_000);
    assert_eq!(f_fail.balance(&f_fail.fee), 0);
    assert_eq!(f_fail.balance(&f_fail.r1), 0);
    assert_eq!(f_fail.balance(&f_fail.r2), 0);
    assert_eq!(f_fail.balance(&f_fail.route), 0);
    assert!(!f_fail.escrow_client().is_released(&0));
}

#[test]
fn works_with_stellar_asset_contract() {
    let f = Fixture::new(true, 30, &[40_000_000, 60_000_000], Vec::new(&Env::default()));
    let receipt = f.route_client().release(&0, &39_880_000);
    assert_eq!(receipt.credits, vec![&f.env, 27_916_000, 11_964_000]);
    assert_eq!(f.balance(&f.r1), 27_916_000);
    assert_eq!(f.balance(&f.r2), 11_964_000);
    assert_eq!(f.balance(&f.fee), 120_000);
    assert_eq!(f.balance(&f.route), 0);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_overlapping_client_and_recipient() {
    let env = Env::default();
    let escrow = Address::generate(&env);
    let asset = Address::generate(&env);
    let fee = Address::generate(&env);
    let client = Address::generate(&env);
    let r2 = Address::generate(&env);
    let splits = vec![
        &env,
        MilestoneSplit {
            recipients: vec![&env, (client.clone(), 5000u32), (r2.clone(), 5000u32)],
        },
        MilestoneSplit {
            recipients: vec![&env, (r2, 10_000u32)],
        },
    ];
    env.register(EscrowReleaseRoute, (escrow, asset, fee, client, splits));
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_single_milestone() {
    let env = Env::default();
    let escrow = Address::generate(&env);
    let asset = Address::generate(&env);
    let fee = Address::generate(&env);
    let client = Address::generate(&env);
    let r1 = Address::generate(&env);
    let splits = vec![
        &env,
        MilestoneSplit {
            recipients: vec![&env, (r1, 10_000u32)],
        },
    ];
    env.register(EscrowReleaseRoute, (escrow, asset, fee, client, splits));
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_bad_bps_sum() {
    let env = Env::default();
    let escrow = Address::generate(&env);
    let asset = Address::generate(&env);
    let fee = Address::generate(&env);
    let client = Address::generate(&env);
    let r1 = Address::generate(&env);
    let r2 = Address::generate(&env);
    let splits = vec![
        &env,
        MilestoneSplit {
            recipients: vec![&env, (r1.clone(), 7000u32), (r2.clone(), 2999u32)],
        },
        MilestoneSplit {
            recipients: vec![&env, (r1, 10_000u32)],
        },
    ];
    env.register(EscrowReleaseRoute, (escrow, asset, fee, client, splits));
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_duplicate_recipient() {
    let env = Env::default();
    let escrow = Address::generate(&env);
    let asset = Address::generate(&env);
    let fee = Address::generate(&env);
    let client = Address::generate(&env);
    let r1 = Address::generate(&env);
    let splits = vec![
        &env,
        MilestoneSplit {
            recipients: vec![&env, (r1.clone(), 5000u32), (r1.clone(), 5000u32)],
        },
        MilestoneSplit {
            recipients: vec![&env, (r1, 10_000u32)],
        },
    ];
    env.register(EscrowReleaseRoute, (escrow, asset, fee, client, splits));
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_recipient_count_above_cap() {
    let env = Env::default();
    let escrow = Address::generate(&env);
    let asset = Address::generate(&env);
    let fee = Address::generate(&env);
    let client = Address::generate(&env);
    let mut too_many = Vec::new(&env);
    for i in 0..17u32 {
        let bps = if i == 0 { 10_000 - 16 * 500 } else { 500 };
        too_many.push_back((Address::generate(&env), bps));
    }
    let r1 = Address::generate(&env);
    let splits = vec![
        &env,
        MilestoneSplit {
            recipients: too_many,
        },
        MilestoneSplit {
            recipients: vec![&env, (r1, 10_000u32)],
        },
    ];
    env.register(EscrowReleaseRoute, (escrow, asset, fee, client, splits));
}

// Keep unused Map warning away cleanly in test binary check.
#[test]
fn config_getter_exposes_immutable_route_terms() {
    let f = Fixture::new(false, 30, &[40_000_000, 60_000_000], Vec::new(&Env::default()));
    let cfg = f.route_client().config();
    assert_eq!(cfg.escrow, f.escrow);
    assert_eq!(cfg.asset, f.asset);
    assert_eq!(cfg.trustless_work_fee, f.fee);
    assert_eq!(cfg.client, f.client);
    assert_eq!(cfg.splits.len(), 2);
}
