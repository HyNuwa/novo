# Testnet settlement monitor

The read-only reader in `src/retention.ts` pins the [pilot deployment](../../contracts/settlement/testnet.md). It checks the instance, code, USDC contract and all sequential persistent link keys (a paid link includes its receipt). It requests at most 200 keys at once. A missing entry is not proof of archival or permission to recreate it.

Remaining lifetime is measured in ledgers. Warn below half the network minimum persistent TTL. The pilot starts at confirmed link 1. A regressing counter or one above 10,000 raises an incident; review before changing that scanning budget. No signing keys or automatic restoration.

## Local history

Apply `apps/worker/monitor.sql` once in a dedicated local PostgreSQL schema before enabling the monitor. The script creates two new tables and a partial index; it does not alter identity tables. Each scan records a snapshot, including outages (ledger 0 means unavailable), and enqueues status changes in the same transaction. A failed scan preserves open incidents. An overlapping scan fails rather than replacing a newer snapshot.

Delivery is ordered and at least once. Failed messages stay pending for the next run. A crash after Telegram accepts a message but before PostgreSQL commits can cause a duplicate. Repeated identical observations do not enqueue additional messages.
