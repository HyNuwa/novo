# Payment rules Specification

## Purpose

Keep price previews and executable terms consistent across both modes. See [MVP scope](../../../docs/scope.md).

## Version 1 compatibility

| Rule | Direct link | Protected agreement |
| --- | --- | --- |
| Price | One positive base amount | Fixed principal equal to the sum of at least two positive milestones |
| Time | Required expiry; optional earlier cutoff | Seven-day review per formal submission; no direct price window |
| Early payment | Optional single lower amount and cutoff together | Not allowed |
| Distribution | One recipient at 100% or an ordered fixed split of up to 16 destinations | One recipient at 100% or a frozen team split per milestone |
| Review | Not allowed | Criteria, evidence requirements, revision allowance and independent resolver required |
| Settlement | One immediate atomic distribution | Upfront funding, then separate approval and release or dispute resolution |
| Release on silence | Not applicable | Not allowed |

The [direct publication](../payment-links/spec.md), [settlement](../settlement/spec.md) and [milestone](../escrow-milestones/spec.md) specifications define the mode-specific checks. [Fee policy](../../../docs/adr/0009-fees.md) is not a creator-editable rule.

## Requirements

### Requirement: Validate combinations
Novo SHALL allow expiry, optional early price and a fixed split for direct links; protected agreements use fixed milestone amounts and per-milestone allocations, with no discount or release by timeout.

#### Scenario: Incompatible selection
- **WHEN** a creator switches a discounted team quote to protected mode
- **THEN** Novo flags the early price and direct expiry, retains the team as an available preset and requires explicit confirmation of each milestone allocation before acceptance

#### Scenario: Time representation
- **WHEN** the creator supplies an ambiguous local cutoff without an offset
- **THEN** Novo requests an unambiguous instant before publication and previews the chosen zone

#### Scenario: Incomplete discount
- **WHEN** the creator enables early payment and supplies only a cutoff or only a reduced price
- **THEN** Novo identifies the missing field and blocks publication without inventing a default

#### Scenario: Unsupported rules
- **WHEN** a draft contains two early prices, an unknown rule or an automatic release instruction
- **THEN** Novo identifies each unsupported rule and retains the draft without publishing or silently discarding terms

#### Scenario: Protected principal mismatch
- **WHEN** two milestones of 400 and 550 are entered for a 1,000 principal
- **THEN** the preview identifies the 50 shortfall and blocks acceptance and funding instead of adjusting a milestone

### Requirement: Preserve reviewed terms
Novo SHALL bind each published link or accepted agreement to its rule version and terms. Changes to a draft SHALL invalidate its previous preview. An unsupported version SHALL block new authorizations without substituting current defaults or hiding existing evidence.

#### Scenario: Team order changes in a draft
- **WHEN** the creator reverses the recipient order after previewing an uneven division
- **THEN** Novo requires a refreshed preview showing the new rounding recipient before publication

#### Scenario: Existing version after a template change
- **WHEN** a newer template changes its default distribution while a published version 1 link remains open
- **THEN** the original link still previews and executes its frozen version 1 distribution

#### Scenario: Unknown version
- **WHEN** the checkout cannot interpret the stored rule version
- **THEN** no signature is requested and previously verified receipts remain available to authorized viewers

### Requirement: Preserve precision
Novo SHALL evaluate prices in integer asset units, reject excess fractional digits or overflow, and use the [settlement](../settlement/spec.md) rounding rule in previews.

#### Scenario: Direct recipient limit
- **WHEN** a creator previews otherwise valid direct terms with 16 ordered destinations
- **THEN** the preview preserves their order and allows publication
- **WHEN** the same total is divided among 17 unique destinations with positive credits
- **THEN** the preview blocks publication and the contract independently rejects the terms

#### Scenario: Boundary preview
- **WHEN** a direct quote has prices 450 and 500 and a 70/30 split
- **THEN** one second before cutoff the preview is 315/135; at cutoff it is 350/150; at expiry no price is payable

#### Scenario: Invalid precision
- **WHEN** a price cannot be represented exactly in supported units
- **THEN** publication fails without silently truncating the amount

#### Scenario: An early price makes a share zero
- **WHEN** the base price is 100 smallest units, the early price is 9 and the ordered shares are 90/10
- **THEN** the early distribution would be 9/0, so Novo blocks publication even though the regular distribution is valid

## Shared v1 acceptance examples

Inputs below use integer asset units, ordered recipients A/B, a cutoff at second 100 and expiry at second 200. Each row starts with a separate open link. Preview and execution must agree given the same ledger time and terms.

| Base | Early | A/B basis points | Second | Result |
| ---: | ---: | --- | ---: | --- |
| 500 | 450 | 7000/3000 | 99 | 315 to A, 135 to B |
| 500 | 450 | 7000/3000 | 100 | 350 to A, 150 to B; a signature for 450 is insufficient |
| 500 | 450 | 7000/3000 | 200 | Expired; no payment |
| 101 | 99 | 7000/3000 | 99 | 70 to A, 29 to B |
| 101 | 99 | 7000/3000 | 100 | 71 to A, 30 to B |
