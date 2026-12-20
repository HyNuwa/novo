# Local foundations

Use Node.js 24 and pnpm 10.32.1 from the repository root. Install with
`pnpm install --frozen-lockfile --ignore-scripts`. Run `pnpm typecheck`,
`pnpm lint`, `pnpm format:check` and `pnpm test`.

## Web process

Run `pnpm dev` and open [the local health endpoint](http://127.0.0.1:3000/api/health).
Expect HTTP 200 with `{"service":"novo-web","status":"ok"}`. This checks only the
Next.js process. There is no checkout page yet. Stop with Ctrl+C.
For a production build, run `pnpm build`, then `pnpm --filter @novo/web start`.

## PostgreSQL and worker

Start a local Docker engine with Compose. Set `NOVO_LOCAL_DB_PASSWORD` in the
shell to a new local-only password. Keep the same password for the existing
volume; changing the environment does not rotate an initialized database password.
Do not commit credentials.

1. Run `docker compose config --quiet` to validate the configuration.
2. Run `docker compose up -d --wait db` to start PostgreSQL on 127.0.0.1:55432.
3. Run `pnpm db:check` in the same shell. The worker executes a read-only query
   through Drizzle, prints `Local PostgreSQL ready` and closes its connection.
4. Run `docker compose stop db` to stop the service without removing data.

This smoke check does not start reconciliation or apply migrations.

## Testnet sign-in API

In a fresh local schema, apply [the identity tables](../packages/database/sql/001_identity.sql)
once. Set the following in the server shell, not in public client variables:

- `NOVO_ORIGIN`: exact browser origin without a trailing slash. Use HTTPS except
  for local development on `http://127.0.0.1:3000` or localhost.
- `NOVO_AUTH_SECRET`: a dedicated disposable Stellar server signing seed, never a payer key.
- `NEXT_PUBLIC_NOVO_AUTH_SIGNER`: only the matching public **G** address, configured
  before starting dev or building the web app. Never put a seed in a public variable.
  Without this signer, Launch App displays a configuration notice.
- `NOVO_LOCAL_DB_PASSWORD`: the local password above. `NOVO_DB_SCHEMA` selects an
  optional isolated schema (default `public`).

Start with `pnpm dev`. In **Launch App**, connect the Varial (formerly Freighter)
desktop extension on Testnet. Confirm the account, hostname and sign-in purpose
before signing. Connecting alone does not open the workspace. Novo checks the
challenge against the configured public signer and shows only the verified
account and workspace ID. There is no payment or mobile wallet flow here.

The extension module exposes no change subscription. While the workspace is
open, Novo reads live wallet state and checks the server session every 2.5 seconds
and on focus. Changes between samples may be missed, especially in background tabs.
Sign out before switching accounts. Closing the dialog also requests logout.
If offline, the view closes but server revocation cannot be guaranteed until
reconnection or session expiry. Reconnect to retry logout.

POST JSON from the same origin and retain browser cookies.

| Endpoint | Request | Success |
| --- | --- | --- |
| POST /api/auth/challenge | Classic `account` and full Testnet passphrase as `network` | `xdr` for local signing, five-minute challenge cookie |
| POST /api/auth/verify | Same fields plus `signedXdr` and challenge cookie | `accountId` and one-hour HttpOnly session cookie |
| GET /api/auth/session | Session cookie and current `X-Novo-Account`, `X-Novo-Network` headers | Verified `accountId` only |
| POST /api/auth/logout | Empty JSON object | Revokes the session and clears both cookies |

Report actual wallet changes immediately and call logout on disconnect. Never
send the challenge to the ledger. Run `pnpm test` with the local database password
set to include the isolated PostgreSQL and route suites; otherwise they are skipped.

## Stellar contracts

Before contract development, verify `rustc --version`, `cargo --version`,
`rustup target list --installed` (look for `wasm32v1-none`) and `stellar --version`.
See the [Stellar setup guide](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup).
No wallet, contract deployment or network transaction is needed for these checks.
