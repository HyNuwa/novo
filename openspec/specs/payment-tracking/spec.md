# Payment tracking Specification

## Purpose

Draft for [P3](../../../docs/scope.md). Direct links follow the rules below. For protected agreements, verify each movement against its contract, milestone where applicable, authorized actor, asset, amount, fees and actual recipients. A deposit acknowledgement is not a payout receipt. Distinguish a payment attempt from a verified payment.

## Requirements

### Requirement: Verify payment evidence
Novo SHALL issue a receipt only after confirming successful settlement for the expected network, contract, link, payer, asset, price and distribution. The receipt SHALL include the amount, asset, ledger timestamp and transaction reference.

#### Scenario: Submission is inconclusive
- **WHEN** the wallet reports submission but settlement cannot yet be verified
- **THEN** checkout shows verification pending without a receipt or a prompt to pay again

#### Scenario: Unrelated successful transaction
- **WHEN** a transaction succeeded for another link with the same amount
- **THEN** Novo rejects it as proof for this link and issues no receipt for it

### Requirement: Reconcile creator history
Novo SHALL show creators their own open, cancelled, expired and paid links, counting each confirmed payment once. A paid link stays paid after its deadline.

#### Scenario: Confirmation recovered after expiry
- **WHEN** a payment settled before expiry but the dashboard first observes it after expiry and processes it twice
- **THEN** the link shows paid, the total increases only once and both observations resolve to the same receipt

#### Scenario: Expired unpaid quote
- **WHEN** the expiry passes without a payment and the unpaid state is confirmed
- **THEN** the dashboard shows expired and checkout no longer offers payment

#### Scenario: Public link visitor
- **WHEN** a visitor opens the shared link without a Novo account
- **THEN** the visitor can review public payment terms but cannot read the creator's private notes or other links
