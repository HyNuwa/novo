use super::*;
use soroban_sdk::{testutils::{Address as _, Ledger}, vec};

mod readiness;

struct Case {
    env: Env,
    contract: Address,
    payer: Address,
    terms: Terms,
    a: Address,
    b: Address,
    admin: Address,
}

impl Case {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        let addr = || Address::generate(&env);
        let (creator, payer, a, b, admin) = (addr(), addr(), addr(), addr(), addr());
        let asset = env.register_stellar_asset_contract_v2(admin.clone()).address();
        let contract = env.register(SettlementContract, (asset.clone(),));
        let terms = Terms {
            creator,
            asset,
            base: 500,
            early: Discount::Early(450, 100),
            expires: 200,
            recipients: vec![&env, (a.clone(), 7000u32), (b.clone(), 3000u32)],
        };
        Self { env, contract, payer, terms, a, b, admin }
    }

    fn client(&self) -> SettlementContractClient<'_> {
        SettlementContractClient::new(&self.env, &self.contract)
    }

    fn fund(&self, amount: i128) {
        token::StellarAssetClient::new(&self.env, &self.terms.asset).mint(&self.payer, &amount);
    }

    fn balances(&self) -> [i128; 4] {
        let t = token::Client::new(&self.env, &self.terms.asset);
        [&self.payer, &self.a, &self.b, &self.contract].map(|who| t.balance(who))
    }
}

#[test]
fn shared_prices_and_atomic_credits() {
    for row in include_str!("../../../fixtures/direct.tsv").lines().skip(1) {
        let mut c = Case::new();
        let mut fields = row.split('\t').skip(1);
        let mut number = || fields.next().unwrap().parse::<i128>().unwrap();
        c.terms.base = number();
        let early = number();
        c.terms.early = if early > 0 { Discount::Early(early, 100) } else { Discount::None };
        let time = number() as u64;
        let price = number();
        c.fund(price);
        let client = c.client();
        let id = client.publish(&c.terms);
        c.env.ledger().set_timestamp(time);
        let result = client.try_pay(&id, &c.payer, &price);
        let first = fields.next().unwrap();
        let expected = match first {
            "Expired" => Some(Error::Expired),
            "PriceChanged" => Some(Error::PriceChanged),
            _ => None,
        };
        if let Some(error) = expected {
            assert_eq!(result, Err(Ok(error)));
            assert_eq!(c.balances(), [price, 0, 0, 0]);
            assert_eq!(client.link(&id).state, State::Open);
        } else {
            let receipt = result.unwrap().unwrap();
            let a = first.parse().unwrap();
            let b = fields.next().unwrap().parse().unwrap();
            assert_eq!(c.balances(), [0, a, b, 0]);
            assert_eq!(receipt.credits, vec![&c.env, a, b]);
            assert_eq!(receipt.payer, c.payer);
            assert_eq!((receipt.price, receipt.at), (price, time));
            c.env.ledger().set_timestamp(201);
            assert_eq!(client.link(&id).state, State::Paid(receipt));
        }
    }
}

#[test]
fn failed_second_transfer_rolls_back_then_retry_wins_once() {
    let c = Case::new();
    let client = c.client();
    let id = client.publish(&c.terms);
    c.fund(315);
    assert!(client.try_pay(&id, &c.payer, &450).is_err());
    assert_eq!(c.balances(), [315, 0, 0, 0]);
    assert_eq!(client.link(&id).state, State::Open);
    c.fund(135);
    client.pay(&id, &c.payer, &450);
    assert_eq!(client.try_pay(&id, &c.admin, &450), Err(Ok(Error::Closed)));
    assert_eq!(client.try_cancel(&id), Err(Ok(Error::Closed)));
    assert_eq!(c.balances(), [0, 315, 135, 0]);
}

#[test]
fn missing_and_cancelled_links_stay_closed() {
    let c = Case::new();
    let client = c.client();
    assert_eq!(client.try_pay(&1, &c.payer, &450), Err(Ok(Error::Missing)));
    let id = client.publish(&c.terms);
    client.cancel(&id);
    assert_eq!(c.env.auths()[0].0, c.terms.creator);
    assert_ne!(id, client.publish(&c.terms));
    assert_eq!(client.try_pay(&id, &c.payer, &450), Err(Ok(Error::Closed)));
    assert_eq!(client.link(&id).state, State::Cancelled);
}

#[test]
fn publication_checks_both_windows_and_asset() {
    let c = Case::new();
    let client = c.client();
    for t in [
        Terms { asset: c.admin.clone(), ..c.terms.clone() },
        Terms { expires: 100, ..c.terms.clone() },
        Terms { base: 450, ..c.terms.clone() },
        Terms { early: Discount::Early(1, 10), ..c.terms.clone() },
        Terms { recipients: vec![&c.env, (c.a.clone(), 5000), (c.a.clone(), 5000)], ..c.terms.clone() },
        Terms { recipients: vec![&c.env, (c.a.clone(), 9999)], ..c.terms.clone() },
    ] {
        assert_eq!(client.try_publish(&t), Err(Ok(Error::Invalid)));
    }
    assert!(matches!(client.try_link(&1), Err(Ok(Error::Missing))));
}

#[test]
fn no_authority_no_change() {
    let c = Case::new();
    let client = c.client();
    c.fund(500);
    let id = client.publish(&c.terms);
    assert_eq!(c.env.auths()[0].0, c.terms.creator);
    c.env.mock_auths(&[]);
    assert!(client.try_publish(&c.terms).is_err());
    assert!(client.try_cancel(&id).is_err());
    assert!(client.try_pay(&id, &c.payer, &450).is_err());
    assert_eq!(client.link(&id).state, State::Open);
    assert_eq!(c.balances(), [500, 0, 0, 0]);
}

#[test]
fn solo_payment_and_expired_cancellation() {
    let mut c = Case::new();
    c.terms.early = Discount::None;
    c.terms.recipients = vec![&c.env, (c.a.clone(), 10000)];
    let client = c.client();
    let id = client.publish(&c.terms);
    c.fund(500);
    assert_eq!(client.try_pay(&id, &c.a, &500), Err(Ok(Error::Invalid)));
    client.pay(&id, &c.payer, &500);
    assert_eq!(c.env.auths()[0].0, c.payer);
    assert_eq!(c.balances(), [0, 500, 0, 0]);
    let next = client.publish(&c.terms);
    c.env.ledger().set_timestamp(200);
    assert_eq!(client.try_cancel(&next), Err(Ok(Error::Expired)));
}
