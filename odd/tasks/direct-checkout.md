# Direct checkout · Testnet pilot

Branch `feat/direct-checkout` from `9211f51` · local work-unit slices, no push.
Increment 2 (`Q1–Q5 / P1–P3 / F3`): connect public guest checkout and creator link management to the verified Stellar Testnet contract `CBJ33LM3DCYJHM5ECKZWGTQTLNSPTSNOLE63W2JGFQUCCYI7L5PRK4BV`.

## Specs

- S1. Pinned Testnet settlement adapter (`apps/web/lib/direct-settlement.ts`) and PostgreSQL persistence (`direct_links`, `payment_attempts`) enforcing ADR-0014 public visibility and single-pending-attempt safety.
- S2. Public guest direct checkout (`/pay/[id]` + `/api/direct/*`) on the Receipt Grid ice surface with collapsed distribution, Testnet fee separation, stale-price reconfirmation, and reconciliation recovery.
- S3. Creator workspace publish & cancel (`/workspace` + `/api/workspace/links/*`) behind verified SEP-10 session.

## Tasks

- T1 · S1 · verified (66/66 tests, incl. isolated PostgreSQL) · inline · PostgreSQL schema (`002_direct_checkout.sql`), store (`packages/database/src/direct.ts`), Testnet settlement adapter (`apps/web/lib/direct-settlement.ts`), and unit/DB tests.
- T2 · S2 · verified (71/71 tests, incl. isolated PostgreSQL) · inline · Public guest direct checkout (`/pay/[id]` + `/api/direct/*`).
- T3 · S3 · verified (72/72 tests, incl. isolated PostgreSQL) · inline · Creator workspace publish and cancel (`/workspace` + `/api/workspace/links/*`).

## Log

- L1. Verified live `scValToNative` shapes on `link(1)` in `@stellar/stellar-sdk` v17.5.0: `state` tuples `["Open"]`, `["Cancelled"]`, `["Paid", { at, credits, payer, price }]`; `early` tuples `["None"]` or `["Early", amount, cutoff]`.
- L2. T1 verified: stopped orphaned port-3182 `next dev` process holding native addons during `pnpm install`, used explicit lexicographical `xdr.ScVal.scvMap`/`scvVec`, decoded `XdrString` function names and `Uint8Array` hashes via `bytesToHex`, and removed redundant `.setTimeout(300)` after `rpc.assembleTransaction`. Passed `pnpm typecheck`, `pnpm lint`, `prettier --check`, `pnpm test` (`11/11` files, `66/66` tests, 0 skipped), and `pnpm build` (Next.js 16.3.4). Local commit only, no push.
- L3. T2 verified: added `directRoutes` factory (`get`, `prepare`, `submit`, `status`), `server-direct.ts`, 4 App Router handlers under `/api/direct/[id]`, and guest Receipt Grid ice checkout `/pay/[id]` (no `@stellar/stellar-sdk` in client bundle; lazy-loads `wallet-login` on click). Passed `pnpm typecheck`, `pnpm lint`, `prettier --check`, `pnpm test` (`12/12` files, `71/71` tests, 0 skipped), and `pnpm build` (Next.js 16.3.4). Local commit only, no push. Visual/browser audit at 320/390/1440 px and real wallet device check remain unverified.
- L4. T3 verified: added `verifySignedPublishEnvelope` and `verifySignedCancelEnvelope`, `workspaceLinksRoutes`, `server-workspace.ts`, 5 App Router endpoints under `/api/workspace/links`, Receipt Grid `/workspace` UI (paper/white solid surfaces, no dots behind forms, 1–16 recipient editor, live early/base split preview), and navigation link from `wallet.tsx`. Passed `pnpm typecheck`, `pnpm lint`, `prettier --check`, `pnpm test` (`13/13` files, `72/72` tests, 0 skipped), and `pnpm build` (Next.js 16.3.4). Local commit only, no push. Visual/browser audit at 320/390/1440 px and real wallet device check remain unverified.
