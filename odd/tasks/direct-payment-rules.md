# Direct payment rules · phase 0
Branch: feat/direct-payment-rules · ask-on-risk · forecast: 300 authored lines, excluding lockfile.
Runner: pnpm, Vitest, TypeScript, ESLint and Prettier. Engram mirror pending: session unregistered.

## Specs
S1. “sip arranca” approves “Inicializar el monorepo con pnpm Workspaces” and “Configurar TypeScript estricto, Vitest, ESLint y Prettier.” Verify package discovery and local tooling.
S2. “Crear el dominio financiero independiente” and “Implementar las primeras reglas de pago mediante TDD.” Follow the [roadmap](../../docs/roadmap.md) and [settlement examples](../../openspec/specs/settlement/spec.md): “Pago anticipado de 450” → “315 / 135”; “Pago normal de 500” → “350 / 150”; reject expiry, replay, stale amount and cancellation, preserve integer remainder and prevent partial credits. Local only.

## Tasks
- T1 · S1 · Inline configuration, delegated installation and independent check (item 5: dependencies). Verified in 8de23c4; see L4.
- T2 · S2 · Inline, single domain behavior. Complete in “feat(domain): simulate direct payment pricing and atomic splits” (L6).

## Log
L1. “sip arranca”
L2. Base 1057bf4. No package manifest or runner before setup. Configuration has no behavior test; check actual tools. No deployment or network required.
L3. Offline installation incomplete: cached metadata resolved typescript-eslint 8.57.1 but brace-expansion 1.1.22 was absent. No lockfile or passing checks yet. Awaiting permission for anonymous npm registry downloads.
L4. “sip autorizo” for anonymous npm registry downloads, no dependency scripts. Installed and verified with a fresh frozen install. pnpm list -r --depth -1, typecheck, lint, format:check and exec vitest --version passed. No domain tests yet. The original checkout uses an isolated store under node_modules; switching stores requires interactive module recreation. Fresh installs do not depend on it. Native review disabled. Mirror pending.
L5. “sip empieza” confirms calculatePrice(), calculateSplit() and settlePayment() as public test boundaries. Baseline 8de23c4. Model one published link in memory; no durable state, wallet or network guarantees.
L6. Vitest RED: missing price, split and settlement implementations, then rejected-case assertions failed before each guard. GREEN: pnpm test passed 22 cases after refactoring. pnpm typecheck, lint, format:check and git diff --check passed. No pre-existing domain behavior to compare. Risk: none for the local simulation. Native review disabled. Approximately 350 authored lines across T1–T2. Next: integration foundations. Engram mirror still pending.
