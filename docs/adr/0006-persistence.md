# 0006 · Separate financial evidence from private workspace data

Accepted · 2026-12-18 · [Related specification](../../openspec/specs/dashboard/spec.md) · [Stack](0016-application-stack.md)

Use PostgreSQL for private teams, draft terms, invitations, agreement revisions, review records, attempts, verified movements, cursors and a notification outbox. Commit evidence, projection updates and outbox entries together.

## Trade-off

A ledger-only design exposes unnecessary details; a database-only paid flag is not proof. Enforce unique network/contract/business identifiers and network/transaction/event keys. Back up private records separately because ledger replay cannot restore them.
