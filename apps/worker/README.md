# Testnet settlement monitor

The read-only reader in `src/retention.ts` pins the [pilot deployment](../../contracts/settlement/testnet.md). It checks the instance, code, USDC contract and all sequential persistent link keys (a paid link includes its receipt). It requests at most 200 keys at once. A missing entry is not proof of archival or permission to recreate it.

Remaining lifetime is measured in ledgers. Warn below half the network minimum persistent TTL. The pilot starts at confirmed link 1. A regressing counter or one above 10,000 raises an incident; review before changing that scanning budget. No signing keys or automatic restoration.
