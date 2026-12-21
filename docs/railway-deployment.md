# Railway deployment guide (Testnet pilot)

Novo deploys on Railway as three services in one project: **Postgres**, **web**, and **worker**. This setup targets the **Stellar Testnet pilot only**; it does not authorize mainnet or real-money operation.

## Architecture

| Service    | Source / Config                             | Purpose                                                                                                                |
| ---------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `Postgres` | Railway PostgreSQL plugin                   | Persistent store for identity, direct links, settlements, protected escrow, and saved teams (`001`–`005`).             |
| `web`      | `railway.web.json` (`Dockerfile.web`)       | Next.js web app and API routes. Runs `node apps/worker/src/migrate.ts` as `preDeployCommand` and serves `/api/health`. |
| `worker`   | `railway.worker.json` (`Dockerfile.worker`) | Continuous reconciliation loop (`node apps/worker/src/run-reconcile.ts --watch`) with independent restarts.            |

Migrations live in `packages/database/sql/` (`001_identity.sql` through `005_saved_teams.sql`). `apps/worker/src/migrate.ts` runs inside a single transaction guarded by a PostgreSQL advisory lock, records SHA-256 checksums in `novo_schema_migrations`, normalizes CRLF to LF before hashing, and is safe to re-run on every deploy.

## 1. Generate a disposable Testnet SEP-10 keypair

Generate a dedicated keypair for SEP-10 authentication only (never a payer or treasury wallet):

```sh
node --input-type=module -e "import { Keypair } from '@stellar/stellar-sdk'; const k = Keypair.random(); console.log('PUBLIC=' + k.publicKey()); console.log('SECRET=' + k.secret());"
```

Store `SECRET` only in `NOVO_AUTH_SECRET` on the `web` service. Store `PUBLIC` in `NEXT_PUBLIC_NOVO_AUTH_SIGNER` on the `web` service before building.

## 2. Provision Railway services

1. Create a new Railway project and add **PostgreSQL** (`Postgres`).
2. Add a GitHub-connected service named **`web`** pointing at this repository.
   - Under **Settings → Config-as-code**, set Railway Config File to `/railway.web.json`.
   - Generate a public domain (e.g. `https://<service>.up.railway.app`).
3. Add a second GitHub-connected service named **`worker`** pointing at the same repository.
   - Under **Settings → Config-as-code**, set Railway Config File to `/railway.worker.json`.
   - Do **not** generate a public domain for `worker`.

## 3. Environment variables

### `web` service

| Variable                                                                           | Value / Notes                                                                                                                                                                             |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                     | `${{Postgres.DATABASE_URL}}` (private Railway network).                                                                                                                                   |
| `NOVO_DB_SCHEMA`                                                                   | `public` (default). Use a dedicated lowercase schema only if isolating environments.                                                                                                      |
| `NOVO_DB_SSL`                                                                      | Leave unset for `*.railway.internal`. Set `require` if connecting over a public TLS URL.                                                                                                  |
| `NOVO_STELLAR_NETWORK`                                                             | `testnet` (default) or `mainnet`.                                                                                                                                                         |
| `NEXT_PUBLIC_NOVO_STELLAR_NETWORK`                                                 | Must match `NOVO_STELLAR_NETWORK`. Baked into the client bundle during `Dockerfile.web` build — trigger a rebuild whenever it changes.                                                    |
| `STELLAR_RPC_URL`                                                                  | HTTPS Stellar RPC URL (required for `mainnet`, e.g. QuickNode).                                                                                                                           |
| `NOVO_DIRECT_CONTRACT_ID`                                                          | Deployed `novo_settlement` contract ID `C…` (required for `mainnet`).                                                                                                                     |
| `NOVO_USDC_SAC`                                                                    | Optional override. Defaults to Circle USDC SAC (`CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` on `mainnet`).                                                                 |
| `NOVO_DIRECT_WASM_DIGEST`                                                          | Optional 64-hex WASM SHA-256 override when deploying a rebuilt `novo_settlement.wasm`.                                                                                                    |
| `NOVO_ORIGIN`                                                                      | Exact public HTTPS origin with no trailing slash (e.g. `https://<service>.up.railway.app`). Required for `__Host-novo-session` cookies.                                                   |
| `NOVO_AUTH_SECRET`                                                                 | Dedicated `S...` seed from Step 1 (server-only).                                                                                                                                          |
| `NEXT_PUBLIC_NOVO_AUTH_SIGNER`                                                     | Matching `G...` public key from Step 1. Baked into the client bundle during `Dockerfile.web` build — trigger a rebuild whenever it changes.                                               |
| `NOVO_PROTECTED_CHECKOUT_ENABLED`                                                  | `true` to enable protected escrow routes after verifying migrations `001`–`005`, or `false` to keep direct-only mode.                                                                     |
| `NOVO_ESCROW_FEE_ADDRESS`                                                          | Optional `G...` fee sink pre-filled in the guided deploy wizard (legacy alias `NOVO_TESTNET_ESCROW_FEE_ADDRESS` still read). Must hold USDC trustline and stay distinct from all parties. |
| `NOVO_ESCROW_TW_WASM` / `NOVO_ESCROW_RELEASE_WASM` / `NOVO_ESCROW_RESOLUTION_WASM` | Optional 64-hex WASM hash overrides for Mainnet escrow deployments.                                                                                                                       |

### `worker` service

| Variable                                    | Value / Notes                                                                                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                              | `${{Postgres.DATABASE_URL}}`.                                                                                      |
| `NOVO_DB_SCHEMA`                            | Must match `web` (`public` by default).                                                                            |
| `NOVO_DB_SSL`                               | Leave unset for `*.railway.internal`, or `require` for public TLS URLs.                                            |
| `NOVO_STELLAR_NETWORK`                      | Match `web` (`testnet` or `mainnet`).                                                                              |
| `STELLAR_RPC_URL`                           | Match `web` (required on `mainnet`).                                                                               |
| `NOVO_DIRECT_CONTRACT_ID`                   | Match `web` (required on `mainnet`).                                                                               |
| `NOVO_USDC_SAC` / `NOVO_DIRECT_WASM_DIGEST` | Match `web` if overridden.                                                                                         |
| `NOVO_PROTECTED_CHECKOUT_ENABLED`           | Match `web`. When `true`, each pass also reconciles bound open escrow agreements and recovers unfinished attempts. |
| `NOVO_RECONCILE_INTERVAL_SECONDS`           | Optional integer `15`–`3600` (default `60`).                                                                       |

> Keep `NOVO_AUTH_SECRET` out of `worker`, and never put secrets in `NEXT_PUBLIC_*` variables.

## 4. Optional retention monitor

`apps/worker/src/check-retention.ts` checks on-chain persistent TTLs every six hours against the separate `novo_monitor` schema (`apps/worker/monitor.sql`). Run it only after applying `monitor.sql` and configuring `NOVO_TELEGRAM_TOKEN`, `NOVO_TELEGRAM_CHAT_ID`, and `NOVO_HEALTHCHECKS_ID` (see [apps/worker/README.md](../apps/worker/README.md)).

## 5. Pilot verification drills

After the first deploy turns healthy, complete these checks before inviting pilot users:

1. **Web healthcheck & migrations:** Confirm `GET https://<domain>/api/health` returns `200 {"service":"novo-web","status":"ok"}` and `web` pre-deploy logs report migrations `001`–`005` applied (subsequent deploys report `applied: []`, `skipped: [001..005]`).
2. **HTTPS session cookie check:** Sign in with a Testnet wallet on the HTTPS domain and verify the browser stores `__Host-novo-session` (`HttpOnly`, `Secure`, `SameSite=Strict`).
3. **Independent worker restart:** Restart `worker` in Railway while `web` stays online; confirm `web` keeps serving `/api/health` and `worker` resumes logging JSON reconciliation summaries without crashing on transient RPC errors.
4. **Backup & restore drill:** Take a `pg_dump` snapshot of `Postgres` into a temporary database or isolated schema, verify row counts across `workspace_accounts`, `direct_links`, `verified_settlements`, `protected_agreements`, and `saved_teams`, then drop the scratch copy.
5. **Real mobile wallet check:** Open a direct payment link and protected agreement on a real phone wallet against Testnet to verify signing UX and viewport spacing.
