# 0002 · Enforce published terms for direct links in one Stellar contract invocation

Proposed · 2026-12-18 · [Settlement spec](../../openspec/specs/settlement/spec.md)

Use a Stellar smart contract (Soroban) to enforce single-use terms and distribute the exact authorized price directly from payer to recipients through the Stellar Asset Contract. Start on Testnet with one pinned test asset representing USDC, never real funds.

## Why not just build a transaction?

Classic transactions support atomic payments and time bounds. Two different wallets can still construct distinct transactions for one URL. The contract gives them a shared record of whether that request was paid. A server-only lock would instead require trusting Novo for uniqueness.

## Direct pilot limit

Limit new direct links to 16 unique payout addresses, counting the creator only when paid. Local [resource measurements](../../contracts/settlement/testnet.md) showed successful payments to 32 destinations but failures at 48 and 64 after publication. Choosing 16 leaves room for real authorization and restoration; it is a product limit, not a verified network maximum. Reassess after simulation. Do not apply it to generic split arithmetic, escrow, or reading existing records.

## Consequences

- Bind publication to the creator's authorization. Bind each payment to the network, contract, link, payer, asset and exact price. Read destinations from frozen terms, not checkout input.
- Use checked integer arithmetic in asset units. Store paid markers durably; archived or missing state must never be treated as an unused link. Define restoration and retention before deployment.
- Atomic execution means one ineligible recipient blocks every payout. Preflight improves the error message but does not replace execution checks.
- No funds remain with Novo for later approval or arbitration. Protected agreements follow [ADR 0012](0012-escrow.md) instead.
