# Direct settlement v1 · local prototype

[Testnet candidate and outstanding deployment checks](testnet.md) · not deployed.

Register with one trusted Stellar Asset Contract address. No asset discovery, upgrades or administrative fund movements. Do not deploy with an arbitrary token: a token that reports success without transferring is outside this trust model.

- `publish(terms)` requires creator authorization and returns a contract-scoped, increasing ID. Amounts are positive integer asset units. `Discount::Early(amount, cutoff)` uses Unix seconds. Provide 1–16 ordered, unique address/basis-point pairs, including the creator if paid. The contract cannot be a destination.
- `link(id)` returns frozen terms and state. Derive expiry from ledger time even if the stored state is open. A missing record is never payable.
- `cancel(id)` requires creator authorization on an unexpired open link.
- `pay(id, payer, authorized)` requires payer authorization for the exact price. The deployment and ID identify immutable terms. A payer cannot be a recipient. Require a fresh signature on price change. Read the receipt alongside the terms: credit positions match recipient order. Only verified chain evidence can establish off-chain payment status.

Run `pnpm contracts:test`, `pnpm contracts:build` and `pnpm test` at the repository root. The [shared vectors](../../fixtures/direct.tsv) use 70/30, cutoff 100 and expiry 200; early = 0 means no discount in the fixture only. Local tests use an SDK test asset, not Circle USDC.

Before any public deployment: pin network, code and issuer, qualify recipient limits, test restoration and retention, verify actual trustline failures and competing wallet submissions, and integrate verified transaction references, checkout and reconciliation. See [ADR-0002](../../docs/adr/0002-direct-settlement.md).
