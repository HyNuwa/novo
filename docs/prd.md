# Product requirements · Testnet pilot

**Goal:** Let a small team quote a client once, show exactly when money moves and reconcile each recipient's share without a spreadsheet. The client should understand whether they are paying now or funding future work before opening a wallet.

The first audience is Latin American creative teams already receiving stablecoins from existing clients. This is a recruitment hypothesis, not evidence of adoption. See [research](research.md) and [scope and exclusions](scope.md).

## User stories and acceptance

| As a… | I need to… | Success I can observe | Scope |
| --- | --- | --- | --- |
| Creator | Reuse a team and quote an early price | I can predict each share in both windows. Editing the team later does not change this quote. | A1, Q1–Q4 |
| Creator | Withdraw an outdated offer | A previously opened checkout cannot settle a cancelled link. | Q5 |
| Client | Review my commitment without guessing the asset or fee | I see the network, total and destination before signing. A changed price needs new consent. | A2, P1–P2 |
| Contributor | Verify my share | A receipt identifies my actual credit, not just the team's gross amount. | P3, F1 |
| Client | Fund work without paying for unreviewed delivery | I can distinguish held funds, approved work and released payments. | E1–E3, E5 |
| Creator | Act if the client disappears | I can see the review deadline and initiate a dispute without another client signature. | E3–E4, F2 |
| Resolver | Decide a contested milestone | I see only the authorized evidence and the financial result of my allocation. | E4, F4 |
| Payer | Recover after losing connectivity | I see a pending attempt instead of a second charge request. | F3 |

The [specification index](README.md) maps these codes to acceptance scenarios. A deployment does not pass solely because a participant can click through the happy path.

## Pilot scorecard · proposed, not measured

Recruit five teams. Compare their last manual workflow with a coached Testnet trial, then ask them to repeat without coaching.

- **Comprehension:** before signing, at least four of five client participants correctly predict destination, amount and next actor in both modes.
- **Activation:** measure median time from a wallet-ready first draft to a shared direct link. Target under one minute; record onboarding separately.
- **Completion:** report confirmed unique requests divided by distinct checkouts started, by mode. Record wallet, balance and trustline failures rather than excluding them.
- **Reuse:** count teams that voluntarily create a second quote within 30 days. Ask why others stopped.
- **Safety:** halt the affected path on any duplicate distribution, unauthorized action, private evidence exposure or unexplained balance. An unresolved attempt is not a success.

## Freemium model · accepted direction

The team lead is the likely buyer. Clients and collaborators do not need a subscription to pay or receive funds. The [Testnet policy](adr/0009-fees.md) takes precedence over all commercial targets below.

| Offering | Novo pricing | What it covers |
| --- | --- | --- |
| Free | No Novo fee for direct payments | Unlimited payment links, expiry, discounts, splits and basic activity |
| Protected | Future target: 0.5% of each successfully released milestone, not the whole deposit | Escrow and milestone workflows, separate from provider and arbitration costs |
| Pro | Optional future subscription; test USD 9/month in interviews | Branding, advanced templates, team management, analytics, exports, custom reminders and API integrations |

**Example, not a live quote:** If a 1,000 USDC release incurs 0.5% for Novo and 0.3% for the provider on the same gross base, the recipient gets 992 USDC. Only 5 USDC is Novo revenue. Network and arbitration costs are not included. Do not apply this formula to refunds or disputed allocations.

Before commercial rollout, validate fee bases, rounding, refund and dispute policy, and whether Pro changes transaction pricing. Compare willingness to pay against storage, reconciliation, support and dispute costs. No paid plan or fee collection is enabled by this decision.
