# Local foundations · phase 1 bootstrap
Branch: feat/local-foundations from a0481a5 · ask-on-risk · forecast 180 authored lines excluding lockfile.
Checks: pnpm, Next build, local HTTP, Docker Compose and CLI probes. Engram mirror pending (unregistered session).

## Specs
S1. “ok empezemos” accepts “Construir las fundaciones de la aplicación: Next.js, PostgreSQL, Drizzle y el entorno de desarrollo de Soroban.” Verify a local web process, a separate worker database probe and the local contract toolchain. Scope: bootstrap only, not authentication, payment submission or a deployment.

## Tasks
- T1 · S1 · Inline, one cohesive workspace setup; delegated install, build and independent verification (item 5: tooling and dependencies). Partial: “chore: bootstrap Next.js and local PostgreSQL worker checks”; live checks pending.

## Log
L1. “ok empezemos”
L2. Baseline a0481a5: no web workspace, local Docker engine pipe unavailable, no rustc, cargo or stellar on PATH. Verify configuration by executing it; no business rules change.
L3. Worker type resolution required a local tsconfig. Fresh offline frozen install, pnpm typecheck, lint, format:check, 22 tests and build passed. GET /api/health returned HTTP 200 on loopback. Compose config passed; both Compose and worker rejected a missing password. Native review disabled.
L4. Pending: start a local Docker engine, obtain the PostgreSQL image, run the database check and provision the missing contract toolchain with user consent. Temporary verification copy cleanup blocked by execution policy.
