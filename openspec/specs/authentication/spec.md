# Authentication and onboarding Specification

## Purpose

Identify creators and agreement participants without making public checkout depend on registration. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Prove account control
Novo SHALL bind a private session to a verified SEP-10 challenge for this domain, classic Stellar account and network, accepting each challenge only once before expiry. Connection alone SHALL NOT grant private access.

#### Scenario: Declined challenge
- **WHEN** a visitor connects a wallet but declines the sign-in challenge
- **THEN** no private session is created and no workspace data is returned

#### Scenario: First visit
- **WHEN** a creator signs a valid Testnet challenge
- **THEN** the creator sees only their own workspace and no transfer is submitted

#### Scenario: Replay or substitution
- **WHEN** a challenge is reused, expired or signed for a different domain, account or network
- **THEN** no session is issued and no private data is shown

### Requirement: Separate workspace identity from signing authority
Novo SHALL resolve a verified network and address to one stable internal account ID, check private agreement roles against the verified wallet and require separate authorization for every financial operation.

#### Scenario: Returning creator
- **WHEN** a creator signs in again using the same verified wallet and network
- **THEN** the existing workspace is restored without creating a duplicate account or granting payment authorization

#### Scenario: Signed in with an unrelated wallet
- **WHEN** an authenticated visitor follows an invitation intended for another wallet
- **THEN** the visitor cannot read private terms, approve milestones or take over the designated role

### Requirement: End a session
Novo SHALL invalidate private access on logout, session expiry, wallet disconnect, account change or network change and require fresh proof before restoring private access.

#### Scenario: Shared browser
- **WHEN** a user signs out and reopens a cached dashboard
- **THEN** private content is cleared and a new challenge is required

#### Scenario: Network changes during a private session
- **WHEN** the connected wallet switches away from the authenticated network
- **THEN** Novo clears private views and rejects reuse of the previous session even after switching back
