# Wallet sign-in · phase 1 integration
Branch feat/wallet-sign-in from 6432af9 · approved local commit chain · forecast 500 authored lines excluding lockfile.
Checks: Vitest, local PostgreSQL, Next build and browser verification. Engram mirror pending (session unregistered).

## Specs
S1. “ok empezemos” accepts “integrar la autenticación con Next.js y Stellar Wallets Kit”. Reuse the [existing server interfaces](../../packages/identity/README.md) for Testnet sign-in. Connecting alone must not grant private access.
S2. Follow [authentication](../../openspec/specs/authentication/spec.md) for session termination and workspace isolation. No payment submission, live deployment or personal wallet access.
S3. “aprobado” confirms “POST /api/auth/challenge”, “POST /api/auth/verify”, “GET /api/auth/session” and “POST /api/auth/logout” with HttpOnly cookies.

## Tasks
- T1 · S1–S3 · Complete. Inline HTTP integration and tests. Independently verified, item 2 (sessions). See L6 for commit boundaries.
- T2 · S1–S2 · Inline wallet integration and tests dependent on T1. Independent verification: items 2 and 5 (wallet and dependencies).

## Log
L1. “ok empezemos”
L2. The web app exposes only a health route. The server already verifies challenges and revokes sessions on reported changes. Wallet change notifications are optional at the module level. Verify state again before private access. No source edits yet.
L3. “aprobado” · Test the four HTTP handlers with disposable keys and the local PostgreSQL fixture. Keep the HTTP slice independent of the wallet UI.
L4. RED: missing handlers and accepted foreign origin. GREEN: 35 tests, typecheck, lint, format check. Independent offline build and loopback HTTP: 401 before login, 200 after signature, 401 with a revoked cookie. No token in JSON. The cookie matches a transaction, not device identity.
L5. Verification schema removed and listener stopped. Temporary build cleanup blocked by policy. Native review disabled; Engram mirror unavailable. T2 has not started.
L6. “apruebo” · First slice: f3e87a7, isolated PostgreSQL fixture (86 changed lines, 7 tests passed). Second slice: “feat(web): expose Testnet sign-in and session routes”, HTTP handlers, configuration, tests and documentation. No remote delivery authorized.
