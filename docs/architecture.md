# Proposed architecture

**Authority:** Novo records user intent and private workflow history. Stellar confirms financial outcomes. A wallet signature authorizes a specific operation, not every action in a session.

## C4 level 1 · Context

```mermaid
flowchart LR
  Creator[Creator] -->|Publishes and submits work| Novo[Novo]
  Client[Client] -->|Pays or reviews| Novo
  Resolver[Independent resolver] -->|Allocates disputed funds| Novo
  Novo -->|Requests explicit signatures| Wallet[Participant wallet]
  Novo -->|Submits and verifies| Stellar[Stellar Testnet]
  Novo -->|Prepares escrow actions if selected| TW[Trustless Work API]
```

## C4 level 2 · Containers

```mermaid
flowchart LR
  Browser[Web client] <-->|Review and sign| Wallet[Wallet]
  Browser <-->|Session and commands| Server[Application server]
  Server -->|Restricted evidence| Private[Private storage]
  Server <-->|Terms and attempts| DB[(PostgreSQL)]
  Server <-->|Unsigned proposals| Adapter[Escrow provider]
  Server -->|Submit signed transaction| RPC[Stellar RPC]
  RPC <-->|Ledger state| Chain[Direct and escrow contracts]
  Worker[Reconciliation worker] -->|Read results and events| RPC
  Worker -->|Atomic history, cursor and notices| DB
```

The web server and worker share domain rules, not wallet secrets. A browser request can end before reconciliation completes. The worker never approves work or signs financial actions. See [application](adr/0004-application.md) and [persistence](adr/0006-persistence.md).

## Domain ownership and contract responsibilities

| Module | Owns | Must not assume |
| --- | --- | --- |
| Quotes | Versioned schedule, frozen recipient order and preview math | A saved team can change published terms |
| Direct contract | Creator-authorized publication and cancellation; payer-authorized settlement with the pinned asset | A server lock prevents competing transactions |
| Agreements | Consented terms, evidence versions, revision limits and next actor | A review deadline releases money |
| Escrow adapter | Map roles and indices, inspect proposed operations, normalize fees and verify deployed identity | Hosted API and direct contract inputs are interchangeable |
| Reconciliation | Verified movements, receipts, stale states and notification deduplication | A submitted hash proves payment |

Direct settlement checks the exact authorized price at ledger time, distributes integer units and consumes the request atomically. Restored state must retain paid and cancelled markers. Protected agreements use separate escrow instances; do not route them through the direct split operation. See [protected payout routes](adr/0015-protected-splits.md), [rules](adr/0007-rules.md) and [contract lifecycle](adr/0010-contract-lifecycle.md).

## Logical ER model · not a migration

```mermaid
erDiagram
  ACCOUNT ||--|{ LOGIN_IDENTITY : authenticates_via
  ACCOUNT ||--o{ WALLET_BINDING : proves_control_of
  ACCOUNT ||--o{ REQUEST : creates
  ACCOUNT ||--o{ TEAM : owns
  TEAM ||--|{ TEAM_MEMBER : lists
  REQUEST ||--o| QUOTE : direct
  QUOTE ||--|{ ALLOCATION : snapshots
  REQUEST ||--o| AGREEMENT : protected
  AGREEMENT ||--|{ PARTICIPANT : assigns
  AGREEMENT ||--|{ MILESTONE : defines
  MILESTONE ||--|{ MILESTONE_ALLOCATION : snapshots
  MILESTONE ||--o{ SUBMISSION : versions
  SUBMISSION ||--|{ EVIDENCE_REF : references
  SUBMISSION ||--o{ REVIEW_ACTION : records
  MILESTONE ||--o| DISPUTE : contests
  REQUEST ||--o{ ATTEMPT : tracks
  REQUEST ||--o{ MOVEMENT : reconciles
  MOVEMENT ||--|{ CREDIT : distributes
  REQUEST ||--o{ NOTICE : generates
```

- Use a stable internal account ID for workspace ownership. In the MVP the only login identity is a verified classic wallet. Resolve each network/address pair to at most one account. A guest payment records its payer on the attempt without creating a login identity. See [ADR 0005](adr/0005-identity.md).
- Exactly one quote or agreement per published request. Keep immutable snapshots separate from editable teams. Identify financial roles by network and address, not display names or login credentials.
- Keep a unique provider index for each milestone within an agreement and one version number per milestone submission. Snapshot recipient position, address and basis points per milestone. Payment entitlement alone grants no review, evidence or release authority. Evidence references are private; store neither file contents nor access URLs on-chain.
- An attempt may fail without a movement. A movement may arrive from outside Novo. Deduplicate by network, transaction and event position; retain contract, asset, operation and optional milestone references. Store exact asset units, never floating-point money.
- Commit movements, dashboard changes, notification outbox and checkpoint together. Deduplicate notices by recipient, subject, version and action. See [reconciliation](adr/0008-reconciliation.md).
