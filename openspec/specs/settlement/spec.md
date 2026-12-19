# Settlement Specification

## Purpose

Draft for [P1–P2](../../../docs/scope.md). Settle one published direct quote without holding money for later release.

## Requirements

### Requirement: Authorize the effective price
Novo SHALL display the current price, asset, network, destinations and deadlines before signing and enforce the exact authorized terms at ledger close time. The base price applies at the cutoff; no payment is valid at or after expiry.

#### Scenario: Price changes while signing
- **WHEN** the payer authorizes 450 before the cutoff but execution occurs at the cutoff when 500 is due
- **THEN** the attempt transfers nothing and the payer must review and authorize 500 separately

#### Scenario: Exact expiry
- **WHEN** a correctly priced payment executes at the expiry timestamp
- **THEN** the contract rejects it without paying recipients or recording a payment

#### Scenario: Substituted terms
- **WHEN** a caller substitutes an asset with the same symbol, changes a recipient or lacks payer authorization
- **THEN** settlement fails without moving payment funds or consuming the link

### Requirement: Distribute the entire payment atomically
Novo SHALL calculate shares in the smallest asset unit, round each share down and assign the entire remainder to the first listed recipient. All transfers and the paid record SHALL succeed together or fail together.

#### Scenario: Discount applies
- **WHEN** the payer authorizes and settles 450 before the cutoff on a 70/30 link
- **THEN** the two recipients receive 315 and 135 respectively and the link becomes paid

#### Scenario: Rounding
- **WHEN** 101 smallest units are distributed at 70/30
- **THEN** the first recipient receives 71 units and the second receives 30, matching the preview

#### Scenario: Recipient cannot receive the asset
- **WHEN** the second recipient lacks the required trustline at execution
- **THEN** neither recipient receives funds, no payment is recorded and the link remains payable until expiry

### Requirement: Prevent repeat settlement
Novo SHALL allow at most one successful payment per link across all payers and attempts, including after archival or restoration.

#### Scenario: Concurrent attempts
- **WHEN** two wallets submit valid payments for the same open link
- **THEN** exactly one succeeds, recipients receive one distribution and the losing attempt creates no payment

#### Scenario: Unavailable state
- **WHEN** the contract cannot establish whether a link is unpaid
- **THEN** it refuses payment rather than initializing a new unpaid record

### Requirement: Preserve finality across restoration and deployment changes
Novo SHALL retain terminal payment markers across restoration and refuse new authorizations against unverified deployments.

#### Scenario: Restored terminal request
- **WHEN** a previously paid or cancelled request is restored and a payer retries it
- **THEN** the original terminal state remains and no new transfer occurs

#### Scenario: Unexpected contract version
- **WHEN** the deployment code differs from the version pinned to the request
- **THEN** Novo blocks signing, flags the mismatch and keeps previously verified receipts readable
