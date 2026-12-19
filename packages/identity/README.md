# Private workspace authentication

Server only. Compose `createIdentity(serverKeypair, trustedDomain, workspaceStore(pg))` with a dedicated SEP-10 signer and a configured domain, never request headers. Use [the schema](../database/sql/001_identity.sql) in a fresh database. No automatic database changes occur on import.

1. Call `createChallenge({account, network})` with a classic G address and the full Testnet passphrase. The wallet signs the returned XDR locally. Do not submit it to the ledger.
2. Call `verifyChallenge(wallet, signedXdr)` before the five-minute expiry. It checks the [SEP-10](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0010.md) signatures for a single key. It does not resolve multisig thresholds. One redemption creates a one-hour session. Keep the raw token out of logs and URLs.
3. Call `authorizeWorkspaceAccess(token, wallet, ownerId)` on each private request. Scope queries to the returned internal ID. This permits owner access only, never agreement roles or payment signatures.
4. Report disconnect as null, and report account/network changes immediately. Call `logout(token)` on sign-out. Until wallet events are wired, the server cannot observe a disconnected browser independently.

Run `pnpm test` with `NOVO_LOCAL_DB_PASSWORD` set in the shell for [local PostgreSQL](../../docs/local-development.md). Without it the database suite is skipped. Tests use disposable keys and a unique temporary schema, not a live wallet or a permanent migration.
