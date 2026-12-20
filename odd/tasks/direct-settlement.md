# Direct settlement · phase 2 local contract
Branch feat/direct-settlement from 7b00c1e · ask-on-risk · one local contract slice (~380 authored lines).
Checks: cargo test, stellar contract build, Vitest, TypeScript, lint. Engram mirror pending: session not registered.

## Specs
S1. “ok sigamos” accepts “Presupuestos con vencimiento.” and “Descuentos por pronto pago.” Local scope: creator-authorized publication, immutable terms, exact ledger cutoff and expiry, cancellation per payment-links and link-lifecycle specs.
S2. “Repartos automáticos entre colaboradores.” and “Liquidación atómica en USDC.” Use the settlement spec and ADR-0016 shared decimal examples. Local SAC stands in for USDC; no issuer selection, deployment, real wallet or real assets.
S3. “Protección contra pagos duplicados.” Terminal state, rejected stale authorizations, rollback and payer checks per settlement spec. Deployment and restoration rehearsals are separate.

## Tasks
- T1 · S1–S3 · Complete locally. Shared vectors in 1ae38c8; contract and native tests in the following commit, "feat(contracts): settle single-use direct quotes atomically". Independently verified for items 2 and 3 (authorization and contract interface).

## Log
L1. “ok sigamos”
L2. Wallet sign-out and returning desktop Testnet sign-in confirmed by user and local database. Baseline contract only reports version. Adopt ADR-0002 locally as a prototype, not deployment policy.
L3. RED: missing settlement methods and state. GREEN: 7 native tests, 48 Vitest tests with PostgreSQL, typecheck, lint, Prettier and 10,000-byte Wasm. Rustfmt component unavailable. Probes confirmed creator-only cancellation, exact payer authority, three-way rounding, rollback and replay rejection.
L4. No Testnet deployment. RDD disabled globally. Scratch cleanup blocked for %TEMP%/drfuvsh3.wio. Actual size above forecast; shared decimal vectors and domain tests can precede the contract slice.
L5. “sip separados” — two local commits, vectors first and contract second. No push or deployment.
