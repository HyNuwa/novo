# Protected checkout · Increment 5

Branch `feat/protected-checkout` from `fcda111` · local work-unit slices, no push.
Increment 5 (`E1–E6`, ADR-0009, ADR-0012, ADR-0013, ADR-0014, ADR-0015, ADR-0016, ADR-0017): protected escrow agreements behind a disabled-by-default pilot gate (`NOVO_PROTECTED_CHECKOUT_ENABLED=true`), pinned Trustless Work V2 WASM + configurable release/resolution routes, 168-hour review policy, versioned evidence, bounded revisions, distinct approval and release, 2-of-3 multisig resolver governance, role-scoped privacy, and live reconciliation.

## Specs

- S1. Pure protected-escrow domain rules (`packages/domain/src/escrow.ts`) and PostgreSQL schema + role-scoped persistence store (`packages/database/sql/004_protected_escrow.sql`, `packages/database/src/escrow.ts`) with full lifecycle, privacy, excess-funding, and post-resolution evidence-purge tests.
- S2. Testnet escrow settlement adapter + gated `/api/escrow/*` routes verifying pinned WASMs, route configs, multisig resolver thresholds, signing intent, and role checks.
- S3. Night-surface `/escrow/[id]` flow + `/workspace` Direct/Protected mode switch and held-in-escrow totals, with pre-funding 2-of-3 lock-risk disclosure and explicit separation of Approve vs Release.
- S4. Live Chrome `kero-audit` across `320/390/1440 px` + full regression suite.

## Tasks

- T1 · S1 · verified (18/18 files, 90/90 tests, 33/33 Rust tests) · inline · Domain rules (`packages/domain/src/escrow.ts`) + PostgreSQL schema/store (`004_protected_escrow.sql`, `packages/database/src/escrow.ts`) + unit and isolated PostgreSQL tests.
- T2 · S2 · verified (20/20 files, 95/95 tests, 33/33 Rust tests, 9 routes built) · inline · Testnet escrow adapter + gated `/api/escrow/*` API routes + route tests.
- T3 · S3 · pending · inline · `/escrow/[id]` night-surface UI + `/workspace` mode switch and held-in-escrow totals.
- T4 · S4 · pending · inline · Live Chrome `kero-audit` + full regression suite.

## Log

- L0. Increment 4 and Check 5 complete on `master` (`fcda111`): Circle Testnet USDC qualification (Experiments 3–4) verified pinned Trustless Work V2 WASM (`3d924165...`), `novo-escrow-release` (`0e402fe5...`), `novo-escrow-resolution` (`0b03e8db...`), and 2-of-3 multisig recovery (`GAR2WCLT...`, tx `84605469...`).
- L1. T1 verified: added pure escrow rules (`packages/domain/src/escrow.ts`, `escrow.test.ts`), schema `004_protected_escrow.sql`, Web Crypto SHA-256 canonical `termsHash`, and role-scoped `protectedEscrowStore` (`packages/database/src/escrow.ts`, `escrow.test.mjs`) enforcing creator/client/collaborator/resolver isolation, ADR-0014 label filtering, bounded revisions, 168h deadline boundary, excess funding reconciliation, and post-resolution evidence purge. Passed `prettier`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (`18/18` files, `90/90` tests, `0` skipped), `pnpm contracts:test` (`33/33`), and `pnpm build`. Kept `packages/database` free of `@novo/domain` link/lockfile churn. Local commit only, no push.
- L2. T2 verified: added `apps/web/lib/protected-escrow.ts` (verifying Trustless Work V2 `3d924165...`, `novo-escrow-release` `0e402fe5...`, `novo-escrow-resolution` `0b03e8db...`, `usdcSac`, route `Config`, escrow roles/milestones, exact `0.3%` breakdowns, ADR-0017 lock-risk disclosure, and signed envelope intent), `protected-routes.ts`, `server-escrow.ts` (disabled by default behind `NOVO_PROTECTED_CHECKOUT_ENABLED=true`), 9 App Router handlers under `/api/escrow/*`, and both adapter + isolated PostgreSQL route tests. Passed `prettier`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (`20/20` files, `95/95` tests, `0` skipped), `pnpm contracts:test` (`33/33`), and `pnpm build` (all 9 new routes listed). Local commit only, no push.
