# Error handling and recovery Specification

## Purpose

Resolve ambiguous attempts without charging twice. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Reconcile uncertain submissions
Novo SHALL persist the attempt identity and signed transaction hash before submission, reconcile uncertain results against ledger evidence and block a competing retry while execution remains possible.

#### Scenario: Timeout
- **WHEN** submission times out and an initial lookup returns NOT_FOUND
- **THEN** the attempt remains pending; a later verified success produces exactly one outcome

#### Scenario: Retry after failure
- **WHEN** the ledger confirms failure and the terms still permit the operation
- **THEN** a fresh simulation and user signature are required; the failed attempt remains visible

### Requirement: Recover gaps
Novo SHALL resume indexing from a durable checkpoint, deduplicate verified events and mark affected records unresolved if no trusted source covers a gap.

#### Scenario: Outside retention
- **WHEN** the saved cursor predates the earliest available ledger
- **THEN** recovery uses a verified backfill or flags incomplete history without inventing receipts

#### Scenario: Unavailable provider
- **WHEN** the escrow API fails during release preparation
- **THEN** the existing milestone remains unchanged and Novo never substitutes a direct payment
