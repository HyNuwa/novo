# Workspace identity · phase 1
Branch feat/workspace-identity from b18b6ca · exception-ok · single authorized work unit.
Vitest, local PostgreSQL, disposable Stellar keys. Engram mirror unavailable: session unregistered.

## Specs
S1. “sip apruebo” confirms “A1 · Autenticación SEP-10” via “createChallenge()” and “verifyChallenge()”. Verify a signed classic Testnet challenge for the configured domain once, before expiry. A returning creator keeps their internal account.
S2. “A2 · Validación de red” via “assertNetwork()”. Refuse non-Testnet attempts; invalidate sessions on reported wallet or network changes.
S3. “F4 · Aislamiento de workspaces” via “authorizeWorkspaceAccess()”. Test “reutilización de desafíos, sesiones expiradas y acceso a datos ajenos” plus logout and disconnect per [authentication](../../openspec/specs/authentication/spec.md). Server interfaces only; no payment authority or wallet UI.

## Tasks
- T1 · S1–S3 · Inline, complete in “feat(identity): verify SEP-10 sign-ins and isolate workspace sessions”. Independently verified (items 2, 4 and 5: authorization, concurrent consumption and inherited dependencies).

## Log
L1. “sip apruebo”
L2. Inherited uncommitted identity/database manifests, web dependencies and lockfile. Offline frozen install confirmed all six workspaces. Local database healthy. No live ledger calls or persistent migration in tests.
L3. RED: missing interfaces, session survived a reported wallet change, same signer reused across domains. GREEN: revoke on mismatch, hash tokens with signer and trusted domain. pnpm test: 30 passed including 7 local database tests. Typecheck, lint and formatting passed.
L4. Independent offline install, full suite and Next build passed for S1–S3. Native review disabled. Temporary verification copy cleanup blocked. No HTTP or wallet UI integration yet. Authored diff exceeds 400 lines including this log, excluding lockfile. Await delivery strategy before commit.
L5. “autorizo” approves the size exception for this commit only. Keep challenge verification and transactional session persistence together.
