# Customer checkout Specification

## Purpose

Explain the action a signature authorizes before any funds move. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Show the payment destination
Novo SHALL distinguish immediate distribution from escrow funding, showing Testnet, asset, price, fees, signing account, destinations and applicable conditions before confirmation.

#### Scenario: Direct visitor
- **WHEN** a payer opens an active direct URL without a Novo login
- **THEN** the public summary is visible and the action says Pay; opening the link never signs or sends

#### Scenario: Protected visitor
- **WHEN** the designated client opens a protected agreement and proves account control
- **THEN** the action says Fund escrow and shows the milestones, release authority, resolver and net payout estimate; no receipt is shown yet

### Requirement: Separate Testnet costs
Novo SHALL charge no platform fee or subscription for any Testnet flow. Before signing, show the transaction source's estimated network cost in test XLM separately from the principal, Novo fee and applicable provider or arbitration deductions. Confirmed receipts SHALL distinguish actual deductions from estimates.

#### Scenario: Direct payment remains free of Novo fees
- **WHEN** a payer reviews a 500-unit Testnet quote split 70/30
- **THEN** the preview shows 350 and 150 to recipients, zero to Novo and the network estimate separately

#### Scenario: Provider deduction is not Novo revenue
- **WHEN** a verified Testnet settlement accounts for 10 units of principal and 0.03 in provider deductions
- **THEN** the receipt shows 9.97 net across recipients, 0.03 for the provider and zero for Novo, excluding network costs from the principal

#### Scenario: Unexpected platform charge
- **WHEN** a proposed Testnet transaction includes a nonzero Novo fee
- **THEN** Novo blocks signing rather than applying commercial pricing to the pilot

### Requirement: Pay as a guest
Novo SHALL allow direct payments without registration, a private session or a login challenge. The payer must still authorize the reviewed transaction in a compatible wallet.

#### Scenario: First-time direct payer
- **WHEN** a guest reviews a direct quote, connects a ready wallet and signs the payment
- **THEN** Novo submits the authorized payment without creating a workspace or requesting a sign-in signature

#### Scenario: Previously authenticated payer
- **WHEN** a signed-in creator opens another team's payment link
- **THEN** the existing session does not authorize the payment and no transaction is submitted without separate wallet consent

### Requirement: Inspect a direct split before signing
Novo SHALL show the merchant, total, asset, fees and conditions first, with a clearly labeled, initially collapsed distribution available without login before signing. The breakdown SHALL list each full destination address and exact amount for the current price, without internal labels.

#### Scenario: Inspect a discounted split
- **WHEN** a visitor expands a 70/30 quote priced at 450 before the cutoff
- **THEN** both addresses appear with 315 and 135, without recipient names, roles or private terms

#### Scenario: Reprice before authorization
- **WHEN** the same quote changes to 500 before signing
- **THEN** the distribution updates to 350 and 150 and the payer must confirm the new total before signing

### Requirement: Reject stale confirmation
Novo SHALL recheck ledger state and simulate the exact operation before requesting authorization.

#### Scenario: Stale checkout
- **WHEN** the payable price changes after review
- **THEN** Novo presents the updated total and waits for explicit confirmation

#### Scenario: Wallet rejection
- **WHEN** the payer declines the signature
- **THEN** no transaction is submitted and the terms remain available for review
