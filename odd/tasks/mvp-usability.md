# MVP usability · Saved teams & guided escrow deploy

Branch `feat/mvp-usability` from `4784fe1` · local work-unit slices, no push.
Closes the two remaining MVP product UX gaps before hosted Testnet pilot deployment: reusable saved teams (`Q3`, [teams spec](../../openspec/specs/teams/spec.md)) and guided on-chain escrow deployment without CLI.

## Specs

- S1. Saved teams (`Q3`): PostgreSQL migration `005_saved_teams.sql`, owner-scoped `savedTeamsStore` (`packages/database/src/teams.ts`), `/api/workspace/teams` and `/api/workspace/teams/[id]` routes, `/workspace` reuse/save/edit/archive UI, and isolated PostgreSQL + route tests.
- S2. Guided escrow contract deployment: deterministic Soroban contract deployment (`prepare-deploy` + multi-step wallet wizard on `/escrow/[id]`) verifying pinned WASMs and binding contracts without CLI.
- S3. Live Chrome `kero-audit` across updated `/workspace` and `/escrow/[id]` (`320/390/1440 px` + `prefers-reduced-motion: reduce`) + full regression suite.

## Tasks

- T1 · S1 · verified (24/24 files, 110/110 tests, 33/33 Rust tests, build clean) · inline · Saved teams schema, store, API routes, `/workspace` UI, and tests.
- T2 · S2 · verified (24/24 files, 112/112 tests, 33/33 Rust tests, 3 new deploy routes built) · inline · Guided Soroban escrow deployment wizard on `/escrow/[id]`.
- T3 · S3 · verified (TOTAL_AUDIT_FINDINGS=0, activeMotionCount=0, 24/24 files, 112/112 tests, 33/33 Rust tests) · inline · Live Chrome `kero-audit` and full regression suite.

## Log

- L0. Increment 6 (`Pilot`) merged to `master` and pushed at `4784fe1`. Branch `feat/mvp-usability` created for the two product usability slices.
- L1. T1 verified: added `packages/database/sql/005_saved_teams.sql`, owner-scoped `savedTeamsStore` (`packages/database/src/teams.ts`, `packages/database/test/teams.test.mjs`), `/api/workspace/teams` and `/api/workspace/teams/[id]` (`workspace-teams-routes.ts`, `server-teams.ts`, `workspace-teams-routes.test.mjs`), and `/workspace` reuse/save/edit/archive UI preserving strict mode row IDs and published links. Passed Prettier, `pnpm typecheck`, `pnpm lint`, `pnpm contracts:test` (`33/33`), `pnpm build`, and `pnpm test` (`24/24` files, `110/110` tests, `0` skipped). Local commit only, no merge or push.
- L2. T2 verified: added deterministic Soroban contract deployment helpers (`deriveEscrowDeploymentIds`, `inspectDeployProgress`, `prepareEscrowDeployStep`, `verifySignedDeployEnvelope`) in `apps/web/lib/protected-escrow.ts` matching live Trustless Work V2 XDR field types and strict lexicographical map keys, gated creator-only routes `/api/escrow/[id]/{deploy-status,prepare-deploy,submit-deploy}`, 5-step Guided Testnet Deployment wizard on `/escrow/[id]` (keeping manual CLI binding inside collapsed `<details>`), and adapter + route tests (`protected-escrow.test.mjs`, `protected-routes.test.mjs`). Passed Prettier, `pnpm typecheck`, `pnpm lint`, `pnpm contracts:test` (`33/33`), `pnpm build`, and `pnpm test` (`24/24` files, `112/112` tests, `0` skipped). Local commit only, no merge or push.
- L3. T3 verified: ran live Chrome `kero-audit` via Playwright against isolated schema `audit_usability_tmp` (migrations `001`–`005`, dropped and verified count `0`) covering `/workspace` saved teams end-to-end (`save`, `select`, `apply in protected mode`, `edit`, `archive`) and `/escrow/[id]` Guided Testnet Deployment wizard (partial steps 1–2 done, step 3 next, pre-filled fee address, manual CLI override collapsed) across `320/390/1440 px` plus `prefers-reduced-motion: reduce`. Result: `TOTAL_AUDIT_FINDINGS=0`, `0` overflow, `0` missing focus rings (excluding `<nextjs-portal>`), `0` console/page errors, `activeMotionCount=0` on both pages. Visually inspected all 4 screenshots. Local commit only, no merge or push.
