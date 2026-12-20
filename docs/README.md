# Novo | MVP documentation

Novo lets teams share a direct payment request or a protected milestone agreement on Stellar Testnet. Increments 0–5 (direct checkout, reconciliation worker, escrow qualification, and gated protected checkout) are implemented and verified; see [Testnet evidence](testnet-evidence.md) and the [pilot scorecard](pilot-scorecard.md) for current proofs and open hosted-pilot decisions.

## Planning guide

1. [Product requirements and pilot measures](prd.md) → [User journeys and design direction](experience.md)
2. [Architecture, contracts and data](architecture.md) → [State transitions](states.md)
3. [Threats and verification](verification.md) → [Pilot scorecard](pilot-scorecard.md) → [Delivery roadmap and open decisions](roadmap.md)

[Product scope](scope.md) · [Glossary](../GLOSSARY.md) · [Market research](research.md) · [Integration research and pilot gates](research-mvp.md) · [Railway deployment](railway-deployment.md)

## Two walkthroughs

- **Direct:** A studio quotes 500 with an early price of 450 and a 70/30 split. The recipients get 315/135 before the cutoff or 350/150 afterward. The link cannot settle after expiry, cancellation or previous payment.
- **Protected:** A client funds 1,000 upfront. In a zero-fee example, approval alone leaves 1,000 held. Releasing design pays 400. If delivery is disputed, a resolver could return 150 and pay 450. The creator receives 850 total, the client recovers 150 and nothing remains held.

## OpenSpec drafts

| Scope | Capability                                                           |
| ----- | -------------------------------------------------------------------- |
| A1    | [Sign-in](../openspec/specs/authentication/spec.md)                  |
| A2    | [Wallet readiness](../openspec/specs/wallet-management/spec.md)      |
| Q1–Q2 | [Direct quotes](../openspec/specs/payment-links/spec.md)             |
| Q4    | [Rule compatibility](../openspec/specs/payment-rules/spec.md)        |
| Q3    | [Teams](../openspec/specs/teams/spec.md)                             |
| Q5    | [Cancel and replace](../openspec/specs/link-lifecycle/spec.md)       |
| P1    | [Checkout](../openspec/specs/checkout/spec.md)                       |
| P2    | [Direct distribution](../openspec/specs/settlement/spec.md)          |
| E1–E6 | [Escrow and milestones](../openspec/specs/escrow-milestones/spec.md) |
| P3    | [Verified receipts](../openspec/specs/payment-tracking/spec.md)      |
| F1    | [Activity](../openspec/specs/dashboard/spec.md)                      |
| F2    | [Notifications](../openspec/specs/notifications/spec.md)             |
| F3    | [Recovery](../openspec/specs/recovery/spec.md)                       |
| F4    | [Security and privacy](../openspec/specs/security-privacy/spec.md)   |

Run `openspec validate --specs --strict --no-interactive` from the repository root. Validation checks document structure, not product behavior.

## Architecture decisions

Both payment modes are in scope. Decisions are proposed unless marked accepted.

- [0001 Stellar settlement network](adr/0001-stellar.md) — accepted
- [0002 Direct settlement](adr/0002-direct-settlement.md)
- [0003 Payment proof](adr/0003-payment-proof.md)
- [0004 Use a modular application and a separate contract](adr/0004-application.md) — accepted
- [0005 Progressive authentication without custody](adr/0005-identity.md) — accepted
- [0006 Separate financial evidence from private workspace data](adr/0006-persistence.md) — accepted
- [0007 Use two constrained payment presets](adr/0007-rules.md)
- [0008 Reconcile by ledger position and verified event identity](adr/0008-reconciliation.md)
- [0009 Separate Novo pricing from network and provider costs](adr/0009-fees.md) — accepted
- [0010 Pin deployment identity instead of silently upgrading agreements](adr/0010-contract-lifecycle.md)
- [0011 Separate deterministic checks from Testnet evidence](adr/0011-verification.md)
- [0012 Isolate protected agreements behind a Trustless Work adapter](adr/0012-escrow.md) — accepted for Testnet pilot
- [0013 Review evidence and escalate silence without automatic payout](adr/0013-milestone-review.md) — accepted policy
- [0014 Show payment destinations without publishing team records](adr/0014-split-visibility.md) — accepted policy
- [0015 Separate protected release and resolution routes](adr/0015-protected-splits.md) — accepted for Testnet pilot
- [0016 Start with a TypeScript workspace and a separate Rust contract](adr/0016-application-stack.md) — accepted
- [0017 Govern the Testnet pilot resolver with a 2-of-3 multisig](adr/0017-pilot-resolver-governance.md) — accepted Testnet pilot policy

## Before the pilot

Repeat the role and refund checks against the intended deployment and test asset. Agree on a resolver, fees and a recovery process for unresponsive participants. Test wallet friction and direct rounding with pilot teams. See the [evidence checklist](research-mvp.md).
