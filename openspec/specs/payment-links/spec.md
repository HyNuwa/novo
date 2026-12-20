# Payment links Specification

## Purpose

Draft for [Q1–Q3](../../../docs/scope.md). For direct mode only. Let creators publish understandable terms without writing code.

## Requirements

### Requirement: Publish a single-use quote
Novo SHALL require creator authorization, a positive base amount in the configured asset, a future expiry and a valid distribution before publishing a unique link with immutable financial terms.

#### Scenario: Solo creator
- **WHEN** a creator publishes a 500 USDC test quote payable to themselves with no discount and a future expiry
- **THEN** Novo returns a shareable link showing a single price and a 100% allocation to that creator

#### Scenario: Invalid publication
- **WHEN** authorization is missing, the amount is nonpositive or the expiry is not in the future
- **THEN** Novo rejects publication and creates no payable link

### Requirement: Preview both prices
Novo SHALL accept an optional positive early price below the base price with a future cutoff strictly before expiry and show the amount each recipient would receive in each window.

#### Scenario: Discounted team quote
- **WHEN** a creator previews 450 USDC before the cutoff and 500 USDC afterward with a 70/30 split
- **THEN** the preview shows 315/135 and 350/150 USDC respectively, with both deadlines and their time zone

#### Scenario: Invalid price window
- **WHEN** the cutoff equals expiry or the early price equals the base price
- **THEN** publication is blocked and the invalid field is identified

### Requirement: Freeze a reusable split
For new direct links, Novo SHALL snapshot 1–16 unique ordered recipients (including the creator if paid) and their positive integer shares totaling 10,000 basis points, rejecting duplicate destinations and zero payouts at any offered price.

#### Scenario: Team changes after publication
- **WHEN** the creator changes a saved team from 70/30 to 60/40
- **THEN** an existing 70/30 link retains its original recipients and shares and a new quote can use 60/40

#### Scenario: Invalid distribution
- **WHEN** the shares total 9,999 basis points or the same address appears twice
- **THEN** no payable link is created
