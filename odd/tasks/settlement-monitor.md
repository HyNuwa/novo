# Settlement monitor · Testnet pilot
Branch feat/settlement-monitor from 46dbbad · ask-on-risk · forecast ~550 authored lines · three local commits on one branch, no push.
Vitest, isolated local PostgreSQL, simulated HTTP, typecheck, lint, Prettier. Engram mirror pending.

## Specs
S1. “avanzamos” accepts “Worker de Novo” and “Consultar Stellar cada 6 horas.” Inspect the pinned code, instance, USDC SAC and retained links including receipts. Test healthy, low TTL, missing data and RPC failures. No signing or renewal.
S2. “PostgreSQL” · “Guardar el historial y evitar alertas duplicadas.” Verify repeat observations, transitions, recovery and pending delivery with isolated PostgreSQL.
S3. “Telegram” · “Recibir alertas sin abrir Novo.” and “Healthchecks.io” · “Detectar si el worker deja de ejecutarse.” Test success and failures without contacting real services. Assumption: run a one-shot worker from a six-hour scheduler; configure external services separately.

## Tasks
- T1 · S1 · e59acb5 (3 tests) · inline · Testnet reader and threshold checks. Risk: item 5 (worker SDK dependency).
- T2 · S2 · 69a3237 (isolated PostgreSQL) · inline · history and delivery queue consuming T1. Risk: items 1, 4 (schema and overlapping runs).
- T3 · S1–S3 · verified (57 tests + independent review) · inline · scheduled command and notifications consuming T2. Risk: item 2 (service credentials).

## Log
L1. “avanzamos”
L2. 2026-12-20. Local implementation only. Dependent slices share worker integration; no parallel writers. Independent verification after local checks. No external setup, live sends, push or merge authorized.
L3. “sip” — three commits on the same feature branch. T1 RED missing reader; GREEN 3 Vitest cases with mocked RPC and real SDK keys. Pilot scan bound 10,000 IDs; alert rather than trust larger counters.
L4. T2 RED missing history; GREEN isolated PostgreSQL transitions and pending delivery. Explicit JSON serialization avoids an object binding error with the local driver.
L5. T3 RED missing command adapter and watch function; GREEN simulated delivery and six-hour cadence. Parallel integration tests exposed cross-schema contention from a global advisory lock; use a table-scoped lock. Watch mode and one-shot scheduling are alternatives.
L6. Independent verification confirmed Stellar SDK v17.5.0 XDR roundtrip compatibility and Node 24 native TypeScript execution of the entrypoint, tightened `--watch` CLI argument count validation, fixed `apps/worker/tsconfig.json` Prettier formatting, and verified 57/57 tests with isolated PostgreSQL plus typecheck and lint; ready for the third local commit (no push, merge, or live external calls).
