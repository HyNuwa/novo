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

## Stellar contracts

Before contract development, verify `rustc --version`, `cargo --version`,
`rustup target list --installed` (look for `wasm32v1-none`) and `stellar --version`.
See the [Stellar setup guide](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup).
No wallet, contract deployment or network transaction is needed for these checks.
