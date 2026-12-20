# Reconciliation and activity · Increment 3

Branch `feat/reconciliation` from `1c5c3a6` · local work-unit slices, no push.
Increment 3 (`F1–F4`, ADR-0003, ADR-0006, ADR-0008, ADR-0016): rebuildable verified history, checkpointed Stellar Testnet reconciliation worker, personal vs team income projections, collaborator scoping, and deduplicated in-app notifications.

## Specs

- S1. PostgreSQL schema (`003_reconciliation.sql`) and transactional projection + outbox store (`packages/database/src/reconciliation.ts`) verified under 50-way concurrency, rollback on injected failure, post-expiry recovery, collaborator privacy, and retention-gap flagging.
- S2. Checkpointed Stellar Testnet reconciliation worker (`apps/worker/src/reconcile.ts` + CLI + tests) detecting missing/archived entries and advancing cursors safely.
- S3. Authenticated dashboard activity, personal vs team income summary, and in-app notifications (`/api/workspace/activity`, `/api/workspace/notifications`, `/workspace` UI).

## Tasks

- T1 · S1 · verified (76/76 tests, incl. 50-way PostgreSQL concurrency & rollback) · inline · PostgreSQL schema (`003_reconciliation.sql`), reconciliation store (`packages/database/src/reconciliation.ts`), and isolation/concurrency/scoping tests.
- T2 · S2 · verified (79/79 tests, incl. isolated PostgreSQL) · inline · Checkpointed Stellar Testnet reconciliation worker (`apps/worker/src/reconcile.ts` + CLI + tests).
- T3 · S3 · verified (80/80 tests, incl. isolated PostgreSQL) · inline · Authenticated dashboard activity, income breakdown, and in-app notifications UI + API routes.

## Log

- L1. T1 verified: schema `003_reconciliation.sql` + `reconciliationStore` with schema-scoped `pg_advisory_xact_lock`, paid finality guard, transactional outbox, collaborator scoping, non-regressing cursor, and `bigint` text precision. Passed `pnpm typecheck`, `pnpm lint`, `prettier --check`, `pnpm test` (`14/14` files, `76/76` tests, 0 skipped), and `pnpm build`. Local commit only, no push.
- L2. T2 verified: added subpath exports (`./direct`, `./reconciliation`) on `@novo/database`, `listPendingAttempts`/`getConfirmedAttemptTxHash` helpers, checkpointed `reconcileDirectSettlement` worker and native Node 24 CLI `run-reconcile.ts`. Verified `latestLedgerCloseTime` live shape from Testnet `getHealth()` and explicit narrowing for SDK v17 `GetHealthResponse`. Passed `pnpm typecheck`, `pnpm lint`, `prettier --check`, `pnpm test` (`15/15` files, `79/79` tests, 0 skipped), and `pnpm build`. Local commit only, no push.
- L3. T3 verified: added `workspaceActivityRoutes`, `server-activity.ts`, 3 App Router handlers (`/api/workspace/activity`, `/api/workspace/notifications`, `/api/workspace/notifications/[id]/read`), dashboard activity/income/notifications panels in `/workspace` (separating personal received, team gross managed, held in escrow and Novo fees; surfacing retention gaps; scoping collaborator views), and PostgreSQL route integration tests. Passed `pnpm typecheck`, `pnpm lint`, `prettier --check`, `pnpm test` (`16/16` files, `80/80` tests, 0 skipped), and `pnpm build`. Local commit only, no push. Authenticated `/workspace` visual check awaits local SEP-10 env configuration and real wallet sign-in.
