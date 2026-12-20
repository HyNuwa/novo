# Pilot verification · Increment 6

Branch `feat/pilot-verification` from `bf075af` · local work-unit slices, no push.
Increment 6 (`Pilot`, [verification plan](../../docs/verification.md)): protected escrow reconciliation & crash recovery in `apps/worker`, UI role alignment matching contract/route authority (`client`-only release, `resolver`-only terminal excess withdrawal), browser threat-model proof (cross-account switch privacy, wallet rejection, delayed `202 pending` confirmation, terminal excess visibility, `kero-audit`), and pilot scorecard documenting remaining hosted-pilot decisions.

## Specs

- S1. Protected escrow worker reconciliation (`apps/worker/src/escrow-reconcile.ts`, `run-reconcile.ts`, `packages/database/src/escrow.ts` `escrowRecoveryQueue` + atomic `resolveAttempt`, `apps/worker/test/escrow-reconcile.test.mjs`) recovering pending and confirmed-but-unapplied attempts against pinned contracts and persistent route receipts without inventing missing history or private evidence.
- S2. Escrow UI role alignment (`client`-only release, `resolver`-only terminal excess withdrawal with 2-of-3 multisig XDR handoff), live Chrome threat-model checks, `docs/pilot-scorecard.md` (11-row `docs/verification.md` matrix), and status sync in `docs/roadmap.md` and `docs/README.md`.

## Tasks

- T1 · S1 · verified (22/22 files, 107/107 tests, 33/33 Rust tests, build clean) · delegated map + inline + independent verifier · Protected escrow reconciliation worker, crash-recovery queue, atomic attempt finalization, and isolated PostgreSQL + mock RPC tests.
- T2 · S2 · verified (TOTAL_AUDIT_FINDINGS=0, 22/22 files, 107/107 tests, 33/33 Rust tests) · inline · Escrow UI role alignment, browser threat-model verification, pilot scorecard, and docs sync.

## Log

- L0. Increment 5 (`Protected checkout`) merged to `master` and pushed at `bf075af`. Branch `feat/pilot-verification` created for Increment 6.
- L1. T1 verified: added `apps/worker/src/escrow-reconcile.ts`, opt-in hook in `apps/worker/src/run-reconcile.ts` (`NOVO_PROTECTED_CHECKOUT_ENABLED=true`), `escrowRecoveryQueue` and `status = 'pending'` guard on `resolveAttempt` in `packages/database/src/escrow.ts`, internal subpath imports (`#escrow`, `#rules`) in `packages/domain`, shared mock fixture `apps/web/test/escrow-fixture.mjs`, worker README guidance, and 7 recovery tests in `apps/worker/test/escrow-reconcile.test.mjs`. Re-verified: `pnpm typecheck=0`, `pnpm lint=0`, `pnpm build=0`, `pnpm contracts:test=0` (`33/33`), and `pnpm test=0` (`22/22` files, `107/107` tests, `0` skipped). No Testnet calls, no `public` schema changes, local commit only.
- L2. T2 verified: aligned `/escrow/[id]` UI and `escrow-format.ts` with adapter/contract authority (`Release funds` restricted to `client`, terminal excess withdrawal restricted to `resolver` with generalized 2-of-3 multisig XDR handoff), ran Chrome threat-model checks against isolated schema `audit_pilot_tmp` (dropped and verified count `0`) proving cross-account switch privacy (`creator` -> `Sign out` -> `client`, `0` private labels leaked, `creatorReleaseButtons=0`, `clientReleaseButtons=1`), wallet rejection (`postsAfterReject=0`), delayed `202 pending` confirmation (`postsAfterPending=1`), terminal excess visibility (`creatorHidesReconcile=true`, `resolverSeesReconcile=true`), and `TOTAL_AUDIT_FINDINGS=0` across `320/390/1440 px`. Wrote `docs/pilot-scorecard.md` covering all 11 rows of `docs/verification.md` and synced `docs/roadmap.md` and `docs/README.md`. Local commit only, no merge or push.
