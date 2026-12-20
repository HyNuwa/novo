# 0012 · Isolate protected agreements behind a Trustless Work adapter

Accepted for Testnet pilot · 2026-12-20 · [Related specification](../../openspec/specs/escrow-milestones/spec.md) · [Evidence](../testnet-evidence.md) · [Resolver governance](0017-pilot-resolver-governance.md)

Include escrow and milestones in the MVP. Evaluate Trustless Work multi-release on Testnet behind an adapter for deployment, funding, submission, approval, release, dispute and resolution. Map business milestones to verified provider indices. For team payouts, qualify [both protected routes](0015-protected-splits.md) before enabling funding.

## Trade-off

Building a bespoke escrow would make Novo responsible for the dispute and custody logic. A provider introduces external roles, availability and code risk. Experiment 3 verified the pinned Trustless Work V2 WASM (`3d924165...`) with Circle Testnet USDC for Checks 1–4, 6 and 7, while [ADR-0017](0017-pilot-resolver-governance.md) accepts the Testnet pilot 2-of-3 multisig resolver policy. Keep protected funding disabled until the live 2-of-3 multisig exit path is proven and Increment 5 is delivered.
