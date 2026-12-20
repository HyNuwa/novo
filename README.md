# Novo

Programmable USDC payment links and milestone-protected agreements on Stellar Testnet. Teams quote a client once, show exactly when funds move and split every payout atomically without spreadsheets.

> **Testnet pilot only.** Real-money mainnet deployment requires a separate security, operational, and legal review. Protected checkout is gated behind `NOVO_PROTECTED_CHECKOUT_ENABLED=true`.

## Launching Sunday 20 — Stellar Testnet Pilot

On Sunday, December 20, Novo launches its end-to-end **Stellar Testnet pilot** featuring:

| Capability                     | What ships                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Direct payment links**       | Public `/pay/[id]` checkout with optional early-bird pricing, hard expiry, atomic 1–16 destination splits, exact stroop remainder rules, and zero Novo fees.                                                                                                                                                                                    |
| **Saved reusable teams**       | Owner-scoped teams in `/workspace` with ordered recipients, private labels (never exposed to clients or public checkout), editing, and archival without altering published links.                                                                                                                                                               |
| **Protected milestone escrow** | Private `/escrow/[id]` workflow powered by pinned Trustless Work V2 and custom Soroban release/resolution routes: 168-hour review policy without auto-release, bounded revisions, separate **Approve delivery** and **Release funds** actions, 2-of-3 multisig arbitration, and a 5-step **guided wallet deployment wizard** (no CLI required). |
| **Verified reconciliation**    | Checkpointed worker (`apps/worker`) reconciling direct settlements and protected escrow recovery (pending and confirmed-but-unapplied attempts), flagging retention gaps explicitly, and projecting personal vs. team vs. held balances separately.                                                                                             |

## Workspace map

| Path                          | Responsibility                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `apps/web`                    | Next.js 16 application (`/`, `/workspace`, `/pay/[id]`, `/escrow/[id]`) and API route handlers |
| `apps/worker`                 | Checkpointed reconciliation worker for direct settlements and protected escrow recovery        |
| `contracts/settlement`        | Rust/Soroban atomic direct-settlement contract                                                 |
| `contracts/escrow-release`    | Rust/Soroban milestone release split route                                                     |
| `contracts/escrow-resolution` | Rust/Soroban dispute-resolution and excess-return route                                        |
| `packages/domain`             | Deterministic pricing, split, fee, and escrow lifecycle rules                                  |
| `packages/identity`           | One-use SEP-10 wallet authentication and session checks                                        |
| `packages/database`           | PostgreSQL SQL migrations (`001`–`005`) and role-scoped stores                                 |

## Quick local verification

1. Follow [docs/local-development.md](docs/local-development.md) to configure `.env` and start local PostgreSQL (`compose.yaml`).
2. Run static checks, contract tests, and the full test suite:

   ```powershell
   pnpm typecheck
   pnpm lint
   pnpm contracts:test
   pnpm test
   pnpm build
   ```

3. Review the current Testnet proof and open hosted-pilot decisions in [docs/pilot-scorecard.md](docs/pilot-scorecard.md).

## Documentation

- [Documentation index](docs/README.md) · [Delivery roadmap](docs/roadmap.md)
- [Pilot scorecard](docs/pilot-scorecard.md) · [Testnet evidence](docs/testnet-evidence.md)
- [Design system](DESIGN.md) · [Glossary](GLOSSARY.md)
