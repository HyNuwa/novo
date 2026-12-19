# Dashboard and activity Specification

## Purpose

Show the next action and separate cash received from money held. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Summarize verified activity
Novo SHALL filter by mode and status, show outstanding actions and separate confirmed recipient inflows, escrow held, refunds and fees per network and asset.

#### Scenario: Team income
- **WHEN** a creator receives 350 of a 500 direct payment
- **THEN** the detail shows 500 gross and 350 received by the creator, not 500 as personal income

#### Scenario: Approval outstanding
- **WHEN** a fully funded 1,000 agreement has a 400 milestone approved but not released
- **THEN** the view shows 1,000 held before fees, zero released and the client as next actor

### Requirement: Scope direct payment details to the viewer
Novo SHALL show the owning creator the full named distribution and restrict a verified collaborator's private view to the shared total and payment conditions plus their own identity, internal terms, address, share, credit and status. Use the published allocation rather than current team membership.

#### Scenario: Contributor verifies a personal credit
- **WHEN** the holder of a 30% destination signs in after a 1,000 payment settles
- **THEN** their private dashboard and personal receipt show 1,000 total and 300 credited to them, without other recipients' records

#### Scenario: Owner reconciles a distribution
- **WHEN** the team owner reviews the same payment
- **THEN** the private distribution includes all recipients, their labels, shares and actual credits

### Requirement: Retain evidence
Novo SHALL link each confirmed monetary movement to its own verified reference and label stale projections with their last verified ledger.

#### Scenario: Index lag
- **WHEN** history falls behind the ledger
- **THEN** the dashboard marks totals stale and does not infer a failed payment
