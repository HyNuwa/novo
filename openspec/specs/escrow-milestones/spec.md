# Escrow and milestones Specification

## Purpose

Protect a fixed-price engagement by funding it upfront and releasing each milestone separately. This is the required outcome, not a claim that a provider meets every condition. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Agree on fixed terms
Novo SHALL require a creator, a designated client, an independent resolver, an asset, itemized fees, and at least two ordered positive milestones with recipient allocations, acceptance criteria and review deadlines. The client approves and separately authorizes normal release. The creator is the service provider. For team payouts the provider sees the release contract as sole release signer and receiver, and a distinct resolution contract as sole dispute resolver. Both parties must confirm the same terms before funding.

#### Scenario: Two milestones
- **WHEN** a creator proposes a 1,000 principal with 400 for design and 600 for delivery
- **THEN** both parties see the same terms, roles, amounts, deadlines, dispute process and fee breakdown before commitment

#### Scenario: Invalid schedule
- **WHEN** milestones total 950 against a 1,000 principal or a resolver is missing
- **THEN** activation is blocked and no funding request is issued

#### Scenario: Changed agreement
- **WHEN** a destination, share, recipient order or other milestone term changes after client review
- **THEN** the previous confirmation is invalid for the new proposal; an already funded agreement cannot be replaced in place

### Requirement: Fund once upfront
Novo SHALL bind the accepted agreement to one verified escrow contract, request the full disclosed funding amount from the client and allow work submission only after verifying asset, funding source, roles and exact required balance.

#### Scenario: Partial deposit
- **WHEN** the required opening balance is 1,000 and only 400 arrives
- **THEN** the view shows 400 held and 600 missing, no milestone can be released and no full duplicate funding action is offered

#### Scenario: Excess or unexpected deposit
- **WHEN** the observed balance exceeds the expected amount or the source is unexpected
- **THEN** Novo flags reconciliation, blocks further funding and release actions in Novo and does not promise a refund

#### Scenario: Full funding
- **WHEN** the expected deposit is confirmed
- **THEN** a funding acknowledgement is issued, the creator may submit work and released income remains zero

### Requirement: Freeze the review policy
Novo SHALL require both parties to confirm each milestone's acceptance checklist, evidence required per criterion, seven-day review period and nonnegative whole number of included revision rounds before funding. The original delivery is not a revision.

#### Scenario: Design terms
- **WHEN** the parties agree on desktop and mobile previews plus an editable design file, with two revisions
- **THEN** both see the three criteria, required evidence, two included rounds and named resolver before funding; none can be changed unilaterally afterward

### Requirement: Submit evidence for review
Novo SHALL accept a formal submission only from the creator for a funded, unreleased milestone awaiting delivery or requested changes. Each version must reference private evidence for every agreed criterion and preserve prior versions, authors and submission times. Evidence presence does not establish acceptance.

#### Scenario: Missing evidence
- **WHEN** the creator supplies both previews but omits the agreed editable file reference
- **THEN** Novo identifies the missing criterion and starts no review clock

#### Scenario: Start the review clock
- **WHEN** Novo records a complete formal submission at 2026-12-18 15:00 UTC
- **THEN** both parties see the version and deadline of 2026-12-25 15:00 UTC, exactly 168 hours later; reopening or replaying the submission cannot extend it

### Requirement: Bound revision rounds
Novo SHALL let only the designated client request changes to the current version before its deadline, identifying unmet criteria and explaining the requested corrections. One accepted request consumes one round regardless of the number of criteria. Only a formal resubmission starts a new 168-hour window.

#### Scenario: Request and resubmit
- **WHEN** the client requests changes to two criteria in one request with two rounds available
- **THEN** one round remains, the previous review closes and its reminders stop; the creator's next complete version starts a fresh review without erasing prior feedback

#### Scenario: Duplicate or stale request
- **WHEN** the client repeats a request or targets a superseded submission
- **THEN** neither the current deadline nor the remaining allowance changes

#### Scenario: No rounds left
- **WHEN** the client requests changes with zero remaining rounds
- **THEN** Novo refuses the request, preserves the deadline and offers approval or dispute without forcing acceptance

### Requirement: Review and release
Novo SHALL require explicit client approval of the latest submitted version and a separate authorized release per milestone on the normal path. Only verified final credits to all agreed recipients count as released.

#### Scenario: First release
- **WHEN** the client approves milestone 1 in a fully funded 400/600 agreement
- **THEN** the first milestone is approved but unpaid until release confirms; in a zero-fee fixture this transfers 400 and leaves 600 held

#### Scenario: Review overdue
- **WHEN** the current review reaches its deadline without approval, a valid change request or a dispute
- **THEN** Novo marks it overdue, blocks further revision requests and offers the creator independent escalation without client consent; funds stay held and the client can still approve until a dispute intervenes

#### Scenario: Approval without release
- **WHEN** the client approves but never signs the release
- **THEN** the milestone remains approved and unpaid, and the creator can still escalate without a second client action

#### Scenario: Duplicate request
- **WHEN** a release is requested again for a settled milestone
- **THEN** no second payout occurs and the original proof remains available

### Requirement: Freeze the distribution per milestone
Novo SHALL freeze unique ordered destinations with positive integer shares totaling 10,000 basis points per milestone. Default to the creator at 100%. Before funding, show the designated client each destination, estimated net credit and rounding recipient without private team labels. Block multi-recipient funding unless the adapter can enforce atomic distribution on release and resolution.

#### Scenario: Independent allocations
- **WHEN** the parties accept 70/30 for design and 60/40 for implementation and the creator later edits the saved team
- **THEN** both original splits remain unchanged and recipients gain no approval or dispute rights through their share

#### Scenario: Unsupported distribution
- **WHEN** a provider can only pay one address and onward distribution is unverified
- **THEN** Novo blocks team funding before signature without substituting the creator or a direct payment

### Requirement: Distribute net proceeds automatically
Novo SHALL divide only the team's net award after escrow deductions and client returns, using the [direct rounding rule](../settlement/spec.md). Require positive credits for every recipient of a positive award. A full refund creates no team credit. Settlement and all required transfers must be atomic and execute at most once for the milestone.

#### Scenario: Authorized release with a fee
- **WHEN** a 400 milestone with a 70/30 split is released with a verified fee of 1.20 and no refund
- **THEN** the recipients receive 279.16 and 119.64 in the same transaction without a second distribution action

#### Scenario: Partial return on a different milestone
- **WHEN** a 600 milestone has a 60/40 split and the resolver returns 150 to the client with zero fees
- **THEN** the team receives 270 and 180, the client receives 150 and earlier payouts remain unchanged

#### Scenario: Full return
- **WHEN** the entire remaining principal is returned to the client without fees
- **THEN** no team payment occurs and the milestone is recorded as resolved, not released

#### Scenario: Ineligible recipient
- **WHEN** one destination cannot receive the asset at release
- **THEN** no payout or fee deduction from principal completes, the milestone remains unsettled and no success receipt is issued

### Requirement: Resolve a contested milestone
Novo SHALL allow either party to request a dispute on an unreleased funded milestone, prevent normal release while disputed and accept only a verified designated resolver allocation to the agreed parties. Before signing, distinguish gross principal, fees and net credits. Require net credits plus escrow fees to exhaust the remaining principal and block signing if the adapter's amount convention is unverified.

#### Scenario: Partial refund
- **WHEN** the resolver allocates 150 to the client and 450 to the receiver from 600 in a zero-fee fixture
- **THEN** after confirmation Novo records both movements, preserves the earlier 400 release and closes the agreement with resolution if nothing remains

#### Scenario: Escalation after silence
- **WHEN** the creator requests arbitration for an overdue milestone
- **THEN** Novo records the request as pending until confirmed, suspends normal actions in Novo, and on confirmation gives the named resolver access to the agreed criteria, submission history and feedback for that milestone only

#### Scenario: Resolver unavailable
- **WHEN** the designated resolver has not returned a decision
- **THEN** Novo keeps the dispute visible and unresolved, identifies the pending actor and never infers a payout or refund from elapsed time

#### Scenario: Invalid allocation
- **WHEN** a non-resolver submits an allocation or net credits plus fees do not equal the remaining principal
- **THEN** Novo refuses the request without recording a resolution

#### Scenario: Gross allocation with fee deductions
- **WHEN** a verified gross-input adapter settles 8.5 and 1.5 across two disputes and the confirmed credits are 8.4745 and 1.4955 with 0.03 in fees
- **THEN** Novo reports the actual credits and the fee once, reconciles 10 in principal and never deducts the fee again

#### Scenario: Conflicting actions
- **WHEN** a release confirms before a competing dispute
- **THEN** the ledger outcome prevails and the released amount cannot be refunded by reopening that milestone

### Requirement: Reconcile the agreement
Novo SHALL show held, released, returned and charged amounts separately. Close only when all milestones are terminal and deposits equal confirmed payouts plus returns and escrow fees, excluding separately paid network fees.

#### Scenario: Fee accounting
- **WHEN** 1,000 deposited units produce 997 paid out, 3 in escrow fees and no refund or remaining balance across completed milestones
- **THEN** the receipt shows 997 net and 3 fees; a repeated observation cannot change totals

#### Scenario: Unexplained balance
- **WHEN** all milestones appear terminal but a positive balance remains
- **THEN** the agreement is marked for reconciliation rather than closed

### Requirement: Enforce protected payout routes
Novo SHALL verify the [two routes](../../../docs/adr/0015-protected-splits.md) before team funding and enforce the frozen split on both paths.

#### Scenario: Mismatched roles
- **WHEN** the resolver overlaps the release role, a route differs from the pinned terms or another signer can release independently
- **THEN** Novo blocks funding before requesting a signature

#### Scenario: Unauthorized or repeated release
- **WHEN** a caller invokes escrow without route authority, invokes the route without client authorization or retries a settled milestone
- **THEN** no additional principal moves and the milestone state remains unchanged

#### Scenario: Resolver changes team proportions
- **WHEN** the resolver attempts to replace a team destination or change its frozen percentage
- **THEN** resolution fails without moving principal or closing the dispute

#### Scenario: Positive team award too small
- **WHEN** rounding a positive net award would leave any team recipient with zero units
- **THEN** settlement fails without changing the split or consuming the milestone

#### Scenario: Partial return with fees on both awards
- **WHEN** a 6 XLM dispute awards 4.5 gross to a 60/40 team and 1.5 gross to the client with fees of 0.0135 and 0.0045 respectively
- **THEN** credits are 2.6919, 1.7946 and 1.4955, fees total 0.018 and no principal remains for that milestone
