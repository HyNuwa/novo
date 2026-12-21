# Novo

**One USDC payment link for the whole team.** A client pays once. A Soroban contract on Stellar Testnet splits the payment between collaborators. For work delivered in stages, the client can fund an escrow and release each milestone separately.

[Live demo](https://novoweb-production-6a96a63f.up.railway.app) · [Run locally](#run-the-demo) · [See the screens](#payment-flows) · [How Stellar fits in](#how-stellar-fits-in) · [Testnet evidence](docs/testnet-evidence.md)

## Video walkthrough

Follow a payment from the initial quote to the team split, then see how milestone escrow works and verify a separate release on Stellar Testnet.

https://github.com/user-attachments/assets/38c459cb-0b5b-49a2-b78a-6a3705451aac

75 seconds · Spanish audio and captions · [Download the original MP4 (1080p, 15 MB)](https://raw.githubusercontent.com/HyNuwa/novo/master/docs/videos/Novo-Stellar-Testnet.mp4)

> **Testnet pilot only.** The screenshots show the interactive demo with sample data. It does not publish links, connect a wallet or transfer funds.

## Live demo

![Novo showing a 500 USDC quote, a 450 USDC early price and a 70/30 team split](docs/screenshots/home.png)

Open [novoweb-production-6a96a63f.up.railway.app](https://novoweb-production-6a96a63f.up.railway.app) on Railway (`Postgres` + `web` + `worker`):

- Select **View live demo** to explore payment rules, early-bird pricing, atomic splits and checkout previews without a wallet.
- Open `/workspace` with **Varial (Freighter)** switched to **Stellar Testnet** to sign in via SEP-10 and create direct payment links, saved teams or milestone-protected escrow agreements.
- Check process liveness at [`/api/health`](https://novoweb-production-6a96a63f.up.railway.app/api/health) (`{"service":"novo-web","status":"ok"}`).

## Run the demo

You need Git, **Node.js 24** and **pnpm 10.32.1**. No Docker, wallet, API key or `.env` file is needed for this walkthrough.

1. Clone Novo and enter the project directory.

   ```sh
   git clone https://github.com/HyNuwa/novo.git
   cd novo
   ```

2. Install the versions pinned in the lockfile.

   ```sh
   pnpm install --frozen-lockfile --ignore-scripts
   ```

3. Start the web app from the repository root.

   ```sh
   pnpm dev
   ```

4. Open [127.0.0.1:3000](http://127.0.0.1:3000) and choose **View live demo**. Toggle **Early-bird discount** in the Payment Rule Builder. The team keeps its 70/30 split even as the price changes:

   | Price               | Ana receives | Leo receives |
   | ------------------- | -----------: | -----------: |
   | Early · 450 USDC    |     315 USDC |     135 USDC |
   | Standard · 500 USDC |     350 USDC |     150 USDC |

5. Choose **Create payment link**, enter a project name and amount, then select **Preview checkout**. Close the preview or press Ctrl+C in the terminal to stop the server.

If the page does not load, check the port printed by Next.js. The [health endpoint](http://127.0.0.1:3000/api/health) should return `{"service":"novo-web","status":"ok"}`. This checks the web process only.

## Payment flows

### Direct payment

Set a price, discount deadline and expiration. The contract pays all recipients in one transaction or rolls back the entire split. Saved teams keep recipient labels private.

![Payment Rule Builder with the early discount enabled and payouts of 315 and 135 USDC](docs/screenshots/direct.png)

### Client checkout

The client sees the merchant, project, amount and expiry before signing. A client can pay a direct link without signing into the team's workspace.

![Studio Norte checkout preview for Brand Sprint showing the early price on desktop and mobile](docs/screenshots/checkout.png)

### Protected milestones

Approval and release are separate actions. The 168-hour review window does **not** trigger automatic release. A dispute goes to the pilot's [2-of-3 resolver](docs/adr/0017-pilot-resolver-governance.md).

![Website Redesign escrow with three 800 USDC milestones: released, in review and locked](docs/screenshots/escrow.png)

## How Stellar fits in

```mermaid
flowchart TD
    Wallet["Varial / Freighter"] -->|Signs locally| Web["Novo web app"]
    Web -->|Submits signed transaction| RPC["Stellar RPC"]
    RPC -->|Invokes on Testnet| Contracts["Soroban: direct settlement or escrow"]
    Contracts -->|USDC| Team["Recipients"]
    Worker["Reconciliation worker"] -->|Reads results and receipts| RPC
    Worker -->|Records verified outcomes| DB[(PostgreSQL)]
    Web -->|Reads payment history| DB
```

A wallet signs a SEP-10 challenge to open the workspace. That signature does not move funds. A payment needs a separate signature. If the browser closes after submission, the worker checks the transaction and contract state before recording the result.

**Follow a payment:** [Testnet release on Stellar Expert](https://stellar.expert/explorer/testnet/tx/32862748cd31080dc56d3e4dbf1d1d1fc14c7212dad352dd037b19f9957655ed) · [Expected credits and fee](docs/testnet-evidence.md)

## Beyond the demo

For **Launch App** and the authenticated workspace, stop the demo first. You will need Docker Compose and a desktop wallet set to Stellar Testnet.

1. Set `NOVO_LOCAL_DB_PASSWORD` in your shell, then run `docker compose up -d --wait db` and `pnpm db:check`. Expect `Local PostgreSQL ready`. (Hosted deployments use `DATABASE_URL`; see the [Railway deployment guide](docs/railway-deployment.md).)
2. Apply SQL migrations `001` through `005` with the idempotent runner `pnpm db:migrate` (use `NOVO_DB_SCHEMA` if targeting a dedicated schema).
3. Set `NOVO_ORIGIN=http://127.0.0.1:3000` and configure the [server signing key and matching public address](docs/local-development.md#testnet-sign-in-api). Never use a payer's secret key. Protected checkout is opt-in via `NOVO_PROTECTED_CHECKOUT_ENABLED=true` and requires verified Testnet contracts.
4. Restart `pnpm dev`. Choose **Launch App** → **Connect Varial (Freighter)**. Verify the account and hostname before signing the login challenge.

## Checks

| Command                                       | What it checks                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm test`                                   | Application tests. PostgreSQL suites require the local database password and a running database. |
| `pnpm contracts:test`                         | Rust tests for direct settlement, escrow release and dispute resolution. No wallet required.     |
| `pnpm typecheck` · `pnpm lint` · `pnpm build` | TypeScript, lint rules and the production web build.                                             |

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

## Documentation

- [Documentation index](docs/README.md) · [Railway deployment](docs/railway-deployment.md) · [Delivery roadmap](docs/roadmap.md)
- [Pilot scorecard](docs/pilot-scorecard.md) · [Testnet evidence](docs/testnet-evidence.md)
- [Design system](DESIGN.md) · [Glossary](GLOSSARY.md)
