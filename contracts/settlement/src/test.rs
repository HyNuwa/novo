use super::{SettlementContract, SettlementContractClient, INTERFACE_VERSION};
use soroban_sdk::Env;

#[test]
fn exposes_interface_version_to_adapters() {
    let env = Env::default();
    use soroban_sdk::testutils::Address as _;
    let contract_id = env.register(SettlementContract, (soroban_sdk::Address::generate(&env),));
    let client = SettlementContractClient::new(&env, &contract_id);

    assert_eq!(client.version(), INTERFACE_VERSION);
}
