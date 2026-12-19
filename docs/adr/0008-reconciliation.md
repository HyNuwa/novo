# 0008 · Reconcile by ledger position and verified event identity

Proposed · 2026-12-18 · [Related specification](../../openspec/specs/recovery/spec.md)

Use a checkpointed Stellar RPC reader and transaction lookups. Treat client reports and provider notifications as hints. Record contract identity, ledger, transaction hash, event position, business operation and milestone where applicable.

## Trade-off

Polling individual wallets cannot distinguish similar transfers. Replaying a batch must not duplicate movements. When history is out of range, suspend affected totals until trusted backfill or explicit reconciliation.
