# 0016 · Start with a TypeScript workspace and a separate Rust contract

Accepted · Extends [application boundaries](0004-application.md) and [persistence](0006-persistence.md)

## Decision

Use a modular monolith organized by business capability. Keep the financial rules independent of the web framework, database and wallet. Application services use ports for storage, signing and ledger access. Adapters implement those ports. Run reconciliation in a separate process from the same workspace.

## First increment

Use pnpm Workspaces on Node.js 24. Start with a pure TypeScript rules package, strict type checking and Vitest. Represent amounts in integer asset units using bigint and pass ledger time explicitly.

Use shared fixtures with decimal strings for amounts. Run the [direct settlement cases](../../openspec/specs/settlement/spec.md) against both the TypeScript preview and, later, the Rust contract. A preview never authorizes settlement.

## Integration boundaries

| Unit | Technology | Responsibility |
| --- | --- | --- |
| Web | Next.js App Router, React, Tailwind CSS, shadcn/ui | Render public checkout and the private dashboard. Test browser journeys with Playwright. |
| HTTP and client data | Next.js Route Handlers, Zod, TanStack Query | Validate external inputs at the boundary. Use client queries for changing server data, never as proof of payment. |
| Wallet | Stellar Wallets Kit, WalletConnect, SEP-10 | Start with Varial on desktop. Qualify mobile wallets individually through WalletConnect. Keep signing in the wallet. Use SEP-10 for [private sessions](0005-identity.md), not guest checkout. |
| Reconciliation | Separate Node.js worker, Stellar JS SDK and RPC | Verify ledger evidence, resume from a durable cursor and retry pending notifications independently of browser requests. |
| Storage | PostgreSQL, Drizzle ORM | Commit verified movements, projections and transactional outbox records together. No additional queue for the first pilot. |
| Settlement | Rust, Soroban SDK, Cargo tests and Stellar CLI | Enforce direct payment terms on-chain. Integrate Trustless Work V2 behind the [escrow adapter](0012-escrow.md). Keep protected funding disabled until qualification. |

## Trade-offs and gates

Using one web application avoids a separate HTTP service initially. Keep domain logic portable: [Route Handlers](https://nextjs.org/docs/app/guides/backend-for-frontend) may time out on some hosts. A separate worker adds a process to operate but allows recovery after a browser or web process exits.

Prefer [Drizzle](https://orm.drizzle.team/docs/insert) over Prisma to keep conflict handling visible in the event ingestion query. PostgreSQL uniqueness constraints enforce event identity, not the ORM. Choose [Wallets Kit](https://stellarwalletskit.dev/) over a single-wallet integration to share one signing boundary. The [WalletConnect module](https://stellarwalletskit.dev/wallets/wallet-connect.html) does not establish device compatibility.

## Implementation checks (pending)

- Reproduce type checking and Vitest from a clean checkout. Verify the [Stellar toolchain](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup) before running shared fixtures with Cargo.
- Submit 50 concurrent copies of one verified event to PostgreSQL. Expect one transition and one outbox record. Inject a failure before the outbox write and verify full rollback. Replay after delivery but before acknowledgement and verify no duplicate user-visible effect.
- Test amounts beyond the JavaScript safe integer range without precision loss. Review generated SQL before applying migrations.
- Exercise guest payment, private login, rejection and account changes on actual desktop and mobile wallets. Record supported combinations in the [roadmap](../roadmap.md).
