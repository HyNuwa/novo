# 0015 · Separate protected release and resolution routes

Accepted for Testnet pilot · 2026-12-20 · [Escrow requirements](../../openspec/specs/escrow-milestones/spec.md) · [Testnet evidence](../testnet-evidence.md) · [Resolver governance](0017-pilot-resolver-governance.md)

## Why two routes?

The tested escrow accepts one ordinary receiver per milestone. A receiver that relies on a later withdrawal could leave the team unpaid after the escrow records release. Combining the receiver, release signer and dispute resolver in one contract failed initialization with error 46. Separate provider roles from the people authorizing each action.

## Proposed decision

Before funding, verify the pinned escrow, both route identities and code, asset, roles and frozen milestone allocations against the accepted terms. Reject additional signers or alternate payout paths that could bypass the split.

| Path | Human authority | Provider role and effect |
| --- | --- | --- |
| Normal release | Client, separately after approval | The sole release signer is also the receiver. It calls escrow and credits the frozen team in one transaction. |
| Dispute | Independent resolver, authorizing a client/team allocation | A distinct contract is the sole provider resolver. It directs the refund to the client and distributes only the net team award in that transaction. |

Bind authorization to the agreement, milestone, action and amounts. Neither route accepts replacement team addresses or shares. Use the [settlement rounding rule](../../openspec/specs/settlement/spec.md); never use unrelated balances to cover a shortfall. A full refund skips team transfers. A failed credit must revert the entire settlement. Record actual credits, not the intermediate transfer.

## Consequences

Two contracts add deployment, verification and recovery work. Do not reuse the direct payment operation or fall back to a manual split. Experiment 3 qualified both configurable route contracts (`novo-escrow-release` and `novo-escrow-resolution`) with Circle Testnet USDC against the pinned Trustless Work V2 WASM. Keep protected team funding disabled until the live 2-of-3 multisig exit path under [ADR-0017](0017-pilot-resolver-governance.md) is verified and Increment 5 completes UI, disclosure and evidence integration.
