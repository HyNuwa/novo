# Testnet settlement monitor

The read-only reader in `src/retention.ts` pins the [pilot deployment](../../contracts/settlement/testnet.md). It checks the instance, code, USDC contract and all sequential persistent link keys (a paid link includes its receipt). It requests at most 200 keys at once. A missing entry is not proof of archival or permission to recreate it.

Remaining lifetime is measured in ledgers. Warn below half the network minimum persistent TTL. The pilot starts at confirmed link 1. A regressing counter or one above 10,000 raises an incident; review before changing that scanning budget. No signing keys or automatic restoration.

## Local history

Apply `apps/worker/monitor.sql` once in a dedicated local PostgreSQL schema named `novo_monitor` before enabling the monitor. The script creates two new tables and a partial index; it does not alter identity tables. Each scan records a snapshot, including outages (ledger 0 means unavailable), and enqueues status changes in the same transaction. A failed scan preserves open incidents. An overlapping scan fails rather than replacing a newer snapshot.

Delivery is ordered and at least once. Failed messages stay pending for the next run. A crash after Telegram accepts a message but before PostgreSQL commits can cause a duplicate. Repeated identical observations do not enqueue additional messages.

## Operator setup (not enabled by installation)

Use Node 24 and the local Novo database on loopback port 55432. As the local database owner, run the following once in psql from the repository root, with errors stopping the transaction:

```sql
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA novo_monitor AUTHORIZATION novo;
SET LOCAL search_path = novo_monitor;
\i apps/worker/monitor.sql
COMMIT;
```

Configure a private Telegram bot and a numeric destination chat where the bot can send messages. Create a separate Healthchecks.io check with a six-hour period, a 30-minute grace period and an independent alert channel such as email. Use the UUID from its hc-ping.com URL. Supply these variables securely in the worker process only, never in the web client or version control:

- `NOVO_LOCAL_DB_PASSWORD`
- `NOVO_TELEGRAM_TOKEN` and `NOVO_TELEGRAM_CHAT_ID`
- `NOVO_HEALTHCHECKS_ID` (UUID only)

Run `pnpm --filter @novo/worker monitor` for one live cycle. It contacts Stellar Testnet, writes history, delivers pending Telegram changes and pings Healthchecks. A successful check can still report retention alerts; the heartbeat measures execution, not contract health. RPC, database or Telegram failures trigger a failure ping when reachable. If startup or connectivity fails, a missing heartbeat is the fallback. Confirm the first ping arrived and test the external notification channel before relying on it.

For automatic runs use `pnpm --filter @novo/worker monitor --watch` under a process supervisor on an always-on host. It runs immediately, then every six hours without overlapping scans. Stop with Ctrl+C. Alternatively schedule the one-shot command; never run both. Pending deliveries retry on the next cycle. No service is provisioned automatically.

## Reconciliation

Apply `packages/database/sql/001_identity.sql`, `002_direct_checkout.sql` and `003_reconciliation.sql` in the target PostgreSQL schema (`public` by default, or `NOVO_DB_SCHEMA`). Supply `NOVO_LOCAL_DB_PASSWORD` and run:

```sh
pnpm --filter @novo/worker reconcile
```

Each pass verifies the pinned Testnet contract and USDC asset, resolves pending `payment_attempts`, projects sequential link states into `verified_settlements` and `verified_credits` with transactional outbox notices, flags retention or missing-entry gaps without inventing rows, and advances `reconciliation_cursors`.

### Protected checkout

The default pass remains direct-only. Before opting in, prepare a dedicated
`NOVO_DB_SCHEMA` with migrations 001–004, including
`packages/database/sql/004_protected_escrow.sql`. Set
`NOVO_PROTECTED_CHECKOUT_ENABLED=true` for the worker. The same command then
also checks bound, open agreements and unfinished attempts. It reads Testnet;
it never signs, resubmits or restores transactions.

The JSON result adds `escrow`: `checked` counts verified agreement snapshots,
`confirmed` and `failed` count newly finalized attempts, `pending` counts
outstanding attempts, and `gaps` counts issues requiring investigation.
Nonzero gaps set exit status 1. Retry after RPC outages or delayed confirmation.
For missing history, obtain verified transaction evidence before backfilling.
A missing transaction is not a failure. Never infer a transaction hash from a
route receipt or use the snapshot ledger as the settlement ledger.

The worker replays successful deposits as an absolute total and repairs
confirmations interrupted before projection. It checks route credits against
the frozen split before settling. Delivery does not recreate private evidence.
The current schema tracks excess withdrawals as transactions only: verify
balances separately for agreements marked `needs_reconciliation`. An on-chain
receipt without a matching local attempt is a gap, not an automatic settlement.
