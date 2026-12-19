use super::{SettlementContract, SettlementContractClient, INTERFACE_VERSION};
use soroban_sdk::Env;

#[test]
fn exposes_interface_version_to_adapters() {
    let env = Env::default();
    let contract_id = env.register(SettlementContract, ());
    let client = SettlementContractClient::new(&env, &contract_id);

    assert_eq!(client.version(), INTERFACE_VERSION);
}
