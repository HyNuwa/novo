# Wallet management Specification

## Purpose

Check whether the signing account can complete the intended Stellar action. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Check readiness
Novo SHALL verify the connected account, Testnet network, exact asset, available balance, fee coverage and recipient eligibility before requesting a payment signature.

#### Scenario: Wrong network
- **WHEN** a Mainnet wallet connects to a Testnet quote
- **THEN** signing stays disabled and the payer sees the required network

#### Scenario: Missing trustline
- **WHEN** a destination cannot accept the configured asset
- **THEN** the creator sees which destination needs attention and checkout does not request a signature

#### Scenario: Insufficient funds
- **WHEN** the payer has the token amount but cannot cover the network fee
- **THEN** the shortfall is explained separately from the price and submission is blocked

### Requirement: Require explicit consent
Novo SHALL discard unsigned attempts after an account switch and never request a recovery phrase.

#### Scenario: Switch wallets
- **WHEN** the account changes during review
- **THEN** Novo clears the old quote authorization and repeats readiness checks for the new account
