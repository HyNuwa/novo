# Teams and recipients Specification

## Purpose

Reuse recipient allocations without changing outstanding requests. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Manage an owned team
Novo SHALL let the creator save, rename, edit and archive named ordered recipient lists after validating unique addresses and shares against the [publication rules](../payment-links/spec.md).

#### Scenario: Reuse
- **WHEN** a creator selects a saved 70/30 team for a new quote
- **THEN** both addresses, shares and the rounding recipient appear before publication

#### Scenario: Archive
- **WHEN** the owner archives a team used by an open link
- **THEN** it disappears from new selections while the published distribution is unchanged

#### Scenario: Cross-account access
- **WHEN** another creator requests the team by its identifier
- **THEN** Novo returns neither team details nor write access

### Requirement: Restrict draft changes to the owner
Novo SHALL allow only the owning creator to edit a draft distribution. No role can rewrite a published allocation.

#### Scenario: Recipient attempts to change their share
- **WHEN** a collaborator requests an increase from 30% to 40% on the creator's draft
- **THEN** the request is denied and the original split remains unchanged
