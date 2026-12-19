# 0012 · Isolate protected agreements behind a Trustless Work adapter

Proposed · 2026-12-18 · [Related specification](../../openspec/specs/escrow-milestones/spec.md)

Include escrow and milestones in the MVP. Evaluate Trustless Work multi-release on Testnet behind an adapter for deployment, funding, submission, approval, release, dispute and resolution. Map business milestones to verified provider indices. For team payouts, qualify [both protected routes](0015-protected-splits.md) before enabling funding.

## Trade-off

Building a bespoke escrow would make Novo responsible for the dispute and custody logic. A provider introduces external roles, availability and code risk. Require the [Testnet evidence checklist](../research-mvp.md) before enabling this path. If it fails, keep protected checkout unavailable rather than downgrading guarantees.
