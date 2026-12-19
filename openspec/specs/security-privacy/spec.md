# Security and privacy Specification

## Purpose

Keep account control separate from link possession and private evidence. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Limit disclosure
Novo SHALL restrict agreement details and evidence to authorized participants and the designated resolver; exclude personal notes, contact details, credentials and private files from public ledger metadata, URLs and logs.

#### Scenario: Forwarded agreement
- **WHEN** an unrelated visitor follows a protected URL
- **THEN** only a generic invitation to authenticate is visible and no financial action is enabled

#### Scenario: Publication review
- **WHEN** a creator adds private notes
- **THEN** the public preview warns about visible amounts and addresses and excludes those notes from the transaction

### Requirement: Enforce split visibility before returning data
Novo SHALL apply the [visibility policy](../../../docs/adr/0014-split-visibility.md) on the server to each resource and view, including receipts. Public responses must omit internal team records, not merely hide them visually. Before publication, creators must be warned that the link exposes addresses and amounts and that ordinary ledger transfers are public.

#### Scenario: Administrator opens the public link
- **WHEN** a signed-in team owner requests the public checkout or its public receipt
- **THEN** neither the response nor embedded page data contains recipient names, job titles, contact details or internal agreements

#### Scenario: Collaborator requests another allocation
- **WHEN** a collaborator changes an identifier or supplies an administrator role in a private workspace request
- **THEN** Novo refuses access to another recipient's private information and does not grant edit rights

### Requirement: Validate signing intent
Novo SHALL validate network, contract identity, operation, role, asset, amounts, destinations, fee ceiling and authorization tree against reviewed terms before presenting any unsigned transaction.

#### Scenario: Unexpected operation
- **WHEN** a provider returns a transaction with an extra transfer or a different contract
- **THEN** Novo rejects the transaction before wallet signing and records a redacted diagnostic

#### Scenario: Reviewer impersonation
- **WHEN** a creator supplies the client role through a request field
- **THEN** Novo checks the authenticated account against the agreement and denies approval
