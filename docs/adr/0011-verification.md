# 0011 · Separate deterministic checks from Testnet evidence

Proposed · 2026-12-18 · [Related specification](../../openspec/specs/settlement/spec.md)

Run local rule vectors, contract authorization and invariant tests, then integration tests for replay, outages and role boundaries. Use isolated Testnet accounts for wallet, fee, restoration and escrow acceptance checks.

## Trade-off

Mocks cannot establish provider behavior. Keep Testnet evidence tied to the deployment under test and invalidate it on code or asset changes. Mainnet requires separate review and authorization.
