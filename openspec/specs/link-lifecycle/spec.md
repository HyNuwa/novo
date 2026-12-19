# Link lifecycle Specification

## Purpose

Define the authority and finality of cancellation for direct requests. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Cancel an open link
Novo SHALL allow only the creator to authorize cancellation of an unpaid unexpired direct link and enforce cancellation at settlement, not only in the browser.

#### Scenario: Revoked quote
- **WHEN** the ledger confirms cancellation while a client still has checkout open
- **THEN** a later payment fails and the link shows cancelled with no payment receipt

#### Scenario: Race with payment
- **WHEN** payment settles before cancellation executes
- **THEN** the cancellation fails and the original receipt remains valid

### Requirement: Replace without rewriting
Novo SHALL require a new identifier for changed published terms and distinguish a cancelled link from a reversed payment.

#### Scenario: Reissue
- **WHEN** a creator replaces a cancelled 500 quote with a 550 quote
- **THEN** the old URL stays cancelled and only the new URL offers 550

#### Scenario: Protected agreement
- **WHEN** a participant tries to cancel an active escrow through the direct cancellation action
- **THEN** Novo refuses the operation and shows the applicable agreement process
