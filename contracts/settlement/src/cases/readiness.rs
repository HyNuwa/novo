//! Run against the local optimized Wasm by setting NOVO_TEST_WASM to its absolute path.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{storage::Persistent as _, MuxedAddress as _},
    xdr, MuxedAddress,
};
use std::rc::Rc;

fn candidate() -> Case {
    let mut c = Case::new();
    if let Some(path) = std::env::var_os("NOVO_TEST_WASM") {
        let wasm = std::fs::read(path).expect("read candidate Wasm");
        c.contract = c.env.register(wasm.as_slice(), (c.terms.asset.clone(),));
        assert_eq!(c.client().version(), INTERFACE_VERSION);
    }
    c
}

#[test]
fn archived_records_restore_without_reopening_or_reusing_ids() {
    let c = candidate();
    let client = c.client();
    c.fund(900);
    let paid = client.publish(&c.terms);
    let cancelled = client.publish(&c.terms);
    let receipt = client.pay(&paid, &c.payer, &450);
    client.cancel(&cancelled);
    let before = c.balances();

    // Advance ledger sequence, not time: expiry must not mask a replay.
    let ttl = |id: u64| {
        c.env.as_contract(&c.contract, || c.env.storage().persistent().get_ttl(&id))
    };
    let ledger = c.env.ledger();
    ledger.set_sequence_number(ledger.sequence() + ttl(paid).max(ttl(cancelled)) + 1);
    for (id, expected) in [(paid, State::Paid(receipt)), (cancelled, State::Cancelled)] {
        let restored = client.link(&id);
        let resources = c.env.cost_estimate().resources();
        assert!(resources.persistent_entry_rent_bumps >= 1);
        assert_eq!(ttl(id), ledger.get().min_persistent_entry_ttl - 1);
        assert_eq!(restored.state, expected);
        assert_eq!(restored.terms.recipients, c.terms.recipients);
        assert_eq!(client.try_pay(&id, &c.payer, &450), Err(Ok(Error::Closed)));
        assert_eq!(client.link(&id).state, expected);
    }
    assert_eq!(before, c.balances());
    assert_eq!(client.publish(&c.terms), cancelled + 1);
}

// Generated contract addresses do not need trustlines. Create a funded
// classic account in the test ledger so only the asset trustline is missing.
fn classic(env: &Env) -> Address {
    let address = MuxedAddress::generate(env).address();
    let xdr::ScAddress::Account(account_id) = xdr::ScAddress::from(&address) else {
        panic!("expected classic address");
    };
    let key = xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
        account_id: account_id.clone(),
    });
    let entry = xdr::LedgerEntry {
        last_modified_ledger_seq: 0,
        ext: xdr::LedgerEntryExt::V0,
        data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id,
            balance: 100_000_000,
            flags: 0,
            home_domain: Default::default(),
            inflation_dest: None,
            num_sub_entries: 0,
            seq_num: xdr::SequenceNumber(0),
            thresholds: xdr::Thresholds([1; 4]),
            signers: Default::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
    };
    env.host().add_ledger_entry(&Rc::new(key), &Rc::new(entry), None).unwrap();
    address
}

#[test]
fn missing_trustline_rolls_back_then_same_link_can_settle() {
    let mut c = candidate();
    let asset = token::StellarAssetClient::new(&c.env, &c.terms.asset);
    c.a = classic(&c.env);
    c.b = classic(&c.env);
    c.payer = classic(&c.env);
    asset.trust(&c.a);
    asset.trust(&c.payer);
    c.terms.recipients = vec![&c.env, (c.a.clone(), 7000), (c.b.clone(), 3000)];
    let client = c.client();
    let id = client.publish(&c.terms);
    c.fund(450);
    assert!(client.try_pay(&id, &c.payer, &450).is_err());
    assert_eq!(client.link(&id).state, State::Open);
    let token = token::Client::new(&c.env, &c.terms.asset);
    assert_eq!(token.balance(&c.payer), 450);
    assert_eq!(token.balance(&c.a), 0);
    assert_eq!(token.balance(&c.contract), 0);
    asset.trust(&c.b);
    assert_eq!(c.balances(), [450, 0, 0, 0]);
    client.pay(&id, &c.payer, &450);
    assert_eq!(c.balances(), [0, 315, 135, 0]);
}

#[test]
fn discounted_team_payment_settles_once_at_seven_decimals() {
    rehearse_payment(9_000_000_000, 5_000_000_000, 4_500_000_000, 3_150_000_000, 1_350_000_000);
}

#[test]
fn faucet_budget_covers_a_second_attempt_but_not_a_second_settlement() {
    rehearse_payment(200_000_000, 100_000_000, 90_000_000, 63_000_000, 27_000_000);
}

fn rehearse_payment(funds: i128, base: i128, price: i128, creator: i128, collaborator: i128) {
    let mut c = candidate();
    let asset = token::StellarAssetClient::new(&c.env, &c.terms.asset);
    c.payer = classic(&c.env);
    c.a = classic(&c.env);
    c.b = classic(&c.env);
    for account in [&c.payer, &c.a, &c.b] {
        asset.trust(account);
    }
    c.terms.creator = c.a.clone();
    c.terms.recipients = vec![&c.env, (c.a.clone(), 7000), (c.b.clone(), 3000)];
    c.terms.base = base;
    c.terms.early = Discount::Early(price, 100);
    // Keep enough for a second payment so insufficient funds cannot mask replay.
    assert!(funds - price >= price);
    c.fund(funds);
    let client = c.client();
    let id = client.publish(&c.terms);
    assert_eq!(client.link(&id).state, State::Open);
    c.env.ledger().set_timestamp(99);
    let receipt = client.pay(&id, &c.payer, &price);
    assert_eq!(receipt.payer, c.payer);
    assert_eq!((receipt.price, receipt.at), (price, 99));
    assert_eq!(receipt.credits, vec![&c.env, creator, collaborator]);
    let expected = [funds - price, creator, collaborator, 0];
    assert_eq!(c.balances(), expected);
    assert_eq!(client.link(&id).state, State::Paid(receipt.clone()));
    assert_eq!(client.try_pay(&id, &c.payer, &price), Err(Ok(Error::Closed)));
    assert_eq!(client.link(&id).state, State::Paid(receipt));
    assert_eq!(c.balances(), expected);
}

fn measure(env: &Env, count: u32, action: &str) {
    let r = env.cost_estimate().resources();
    std::println!(
        "meter {count} {action}: cpu={} memory={} disk_reads={} memory_reads={} writes={} read_bytes={} write_bytes={} events={} sdk_fee={}",
        r.instructions, r.mem_bytes, r.disk_read_entries, r.memory_read_entries,
        r.write_entries, r.disk_read_bytes, r.write_bytes, r.contract_events_size_bytes,
        env.cost_estimate().fee().total
    );
    // Testnet ledger 6341129. Transaction envelope and real signatures are not metered.
    assert!(r.instructions <= 400_000_000 && r.mem_bytes <= 41_943_040);
    assert!(r.disk_read_entries <= 200 && r.write_entries <= 200);
    assert!(r.disk_read_bytes <= 200_000 && r.write_bytes <= 132_096);
    assert!(r.contract_events_size_bytes <= 16_384);
}

#[test]
fn split_resources() {
    for count in [1u32, 2, 4, 8, 16, 17, 32] {
        let mut c = candidate();
        let asset = token::StellarAssetClient::new(&c.env, &c.terms.asset);
        c.payer = classic(&c.env);
        asset.trust(&c.payer);
        c.terms.recipients = Vec::new(&c.env);
        c.terms.base = 500 * 10_000_000;
        let price = 450 * 10_000_000;
        c.terms.early = Discount::Early(price, 100);
        for i in 0..count {
            let to = classic(&c.env);
            asset.trust(&to);
            let bps = 10_000 / count + if i == 0 { 10_000 % count } else { 0 };
            c.terms.recipients.push_back((to, bps));
        }
        c.fund(price);
        let client = c.client();
        if count > 16 {
            assert_eq!(client.try_publish(&c.terms), Err(Ok(Error::Invalid)));
            assert!(matches!(client.try_link(&1), Err(Ok(Error::Missing))));
            continue;
        }
        let id = client.publish(&c.terms);
        measure(&c.env, count, "publish");
        assert_eq!(client.link(&id).terms.recipients, c.terms.recipients);
        let receipt = client.pay(&id, &c.payer, &price);
        measure(&c.env, count, "pay");
        let token = token::Client::new(&c.env, &c.terms.asset);
        assert_eq!(token.balance(&c.payer), 0);
        assert_eq!(receipt.credits.len(), count);
        let mut total = 0;
        for (i, (to, _)) in c.terms.recipients.iter().enumerate() {
            let amount = token.balance(&to);
            assert_eq!(amount, receipt.credits.get(i as u32).unwrap());
            total += amount;
        }
        assert_eq!(total, price);
    }
}
