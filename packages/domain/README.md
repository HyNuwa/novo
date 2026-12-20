# Direct payments · local model

Run `pnpm test` from the workspace root. Use `pnpm typecheck`, `pnpm lint` and `pnpm format:check` for static checks.

- `calculatePrice(schedule, ledgerTime)` uses integer timestamps in seconds. The base price starts at the cutoff. Expiry is exclusive.
- `calculateSplit(price, recipients)` takes bigint asset units and ordered, unique recipient identifiers. Shares total 10,000 basis points. The first recipient gets the rounding remainder.
- Create one `LocalPaymentLink` per published link with 1–16 destinations. This cap does not apply to `calculateSplit`. Reuse that instance for all attempts. Its `settlePayment(ledgerTime, authorizedPrice, eligible)` method checks the price and the set of eligible addresses before recording every credit in one state change. A rejected attempt leaves the previous state intact. Calling `cancel()` closes an open link.

This is a synchronous simulation, not proof of payment. The caller supplies the time, price and eligibility. No signature, balance, trustline, real transfer, cross-process exclusion or persistent replay protection is verified here. See the [settlement specification](../../openspec/specs/settlement/spec.md) for contract requirements.
