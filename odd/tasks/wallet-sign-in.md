# Wallet sign-in · phase 1 integration
Branch feat/wallet-sign-in from 6432af9 · approved local commit chain · forecast 500 authored lines excluding lockfile.
Checks: Vitest, local PostgreSQL, Next build and browser verification. Engram mirror pending (session unregistered).

## Specs
S1. “ok empezemos” accepts “integrar la autenticación con Next.js y Stellar Wallets Kit”. Reuse the [existing server interfaces](../../packages/identity/README.md) for Testnet sign-in. Connecting alone must not grant private access.
S2. Follow [authentication](../../openspec/specs/authentication/spec.md) for session termination and workspace isolation. No payment submission, live deployment or personal wallet access.
S3. “aprobado” confirms “POST /api/auth/challenge”, “POST /api/auth/verify”, “GET /api/auth/session” and “POST /api/auth/logout” with HttpOnly cookies.

## Tasks
- T1 · S1–S3 · Complete. Inline HTTP integration and tests. Independently verified, item 2 (sessions). See L6 for commit boundaries.
- T2 · S1–S2 · Verified locally on feat/receipt-grid-landing, inline integration after T1; isolated npm install delegated. Independent verification: items 2, 4 and 5 (sessions, cancellation and dependency). 7f1f8a9 and bd90734.

## Log
L1. “ok empezemos”
L2. The web app exposes only a health route. The server already verifies challenges and revokes sessions on reported changes. Wallet change notifications are optional at the module level. Verify state again before private access. No source edits yet.
L3. “aprobado” · Test the four HTTP handlers with disposable keys and the local PostgreSQL fixture. Keep the HTTP slice independent of the wallet UI.
L4. RED: missing handlers and accepted foreign origin. GREEN: 35 tests, typecheck, lint, format check. Independent offline build and loopback HTTP: 401 before login, 200 after signature, 401 with a revoked cookie. No token in JSON. The cookie matches a transaction, not device identity.
L5. Verification schema removed and listener stopped. Temporary build cleanup blocked by policy. Native review disabled; Engram mirror unavailable. T2 has not started.
L6. “apruebo” · First slice: f3e87a7, isolated PostgreSQL fixture (86 changed lines, 7 tests passed). Second slice: “feat(web): expose Testnet sign-in and session routes”, HTTP handlers, configuration, tests and documentation. No remote delivery authorized.
L7. 2026-12-19 “sip” approves “instalar Stellar Wallets Kit desde npm público, sin credenciales, e implementar el inicio de sesión desde Launch App en Stellar Testnet”. No real wallet access. T1 commit 0a2ad2f. Uncommitted landing remains separate. Kit 2.8.0 installed anonymously; Varial desktop module (formerly Freighter), no mobile claim. Mirror unavailable.
L8. Browser validates signer, hostname, wallet and Testnet before signature. Workspace checks use live module reads on focus and every 2.5 s; sampling limitations documented. RED missing login module, then unresolved sign prompt after close. GREEN 42 tests with local PostgreSQL, typecheck, lint, format. Disposable Chromium extension simulation: HTTP challenge/verify/session, network mismatch, cancellation, manual logout, disconnect; no cookies after revocation. No personal extension used. Independent checks pending.
L9. Independent isolated build, frozen offline install, 7 wallet tests and 6 additional probes passed. Parent rechecked 7 tests and HTTP 200. No real wallet, mobile provider or hosted integration tested. RDD off globally. Temporary copy cleanup denied (%TEMP%/eqhp1ma0.mlp). Local server at port 3182 uses a process-only disposable signer and isolated schema novo_wallet_06f435bbe9664bf687bd8f844c1e0b2e.
L10. “sip guardemos” — local commits approved. No remote delivery authorized.
