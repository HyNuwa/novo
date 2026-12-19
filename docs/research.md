# Novo research | 2026-12-18

> Initial research. The [follow-up study](research-mvp.md) expands the MVP to include protected milestones alongside direct payments.

**Thesis to test:** Small teams that already accept stablecoins need a way to agree on a price and split before a client pays, so one person does not have to collect, reconcile and redistribute the money by hand.

## Evidence and limits

This is desk research, not customer interviews. The first reference group supplied for Novo is the primary comparison set. Product pages describe advertised behavior, not proof of adoption, safety or compatibility with Stellar.

- [Payoneer, 2023, p. 16](https://pubs.payoneer.com/docs/2023-freelancer-insights-report-es.pdf#page=16): 28% of Latin American respondents identified receiving international payments as a challenge, versus 22% elsewhere. That question did not measure demand for programmable links.
- [IPSE, UK](https://www.ipse.co.uk/campaigns/prompt-payment/late-payment-within-the-self-employed-sector) reports late payment and nonpayment among freelancers. UK results cannot establish Latin American prevalence.
- [Bitso, 2025 data published April 2026](https://bitso.com/blog/crypto-landscape-in-latin-america-2025/): USDC and USDT represented 40% of purchases in the retail sample covering Argentina, Brazil, Colombia and Mexico. Purchases are not freelance receipts or proof of Stellar wallet readiness.
- Designers describe [watermarked previews and deposits](https://www.reddit.com/r/graphic_design/comments/1s2foiw/has_anyone_found_a_way_to_send_files_to_clients/) and [pressure to hand over source files before payment](https://www.reddit.com/r/graphic_design/comments/1tayd71/difficult_client_wants_indesign_files_before/). These anecdotes motivate protected delivery, a different problem from distributing money already received.

## Eight product references

| Reference | Observed pattern | Implication for Novo |
| --- | --- | --- |
| [Helio / MoonPay Commerce](https://www.moonpay.com/learn/cryptocurrency/how-businesses-can-accept-crypto-payments) | Hosted checkout, shareable links and multi-wallet splits. | A link with a split alone is not a differentiator. Show the full price schedule before signing. |
| [BUFI, Chainlink hackathon](https://chain.link/hackathon/winners/ai-financial-workspace-legos-ghost-privacy) | Visual agreements, signers, milestones and schedules. | Start with a few compatible rules and a readable preview instead of a general workflow editor. |
| [Smart Invoice](https://www.smartinvoice.xyz/) | Clients fund milestones separately from releasing them; disputes can lock funds. | Never call a deposit a completed payout. Escrow needs a separate lifecycle. |
| [Peanut SDK](https://github.com/peanutprotocol/peanut-sdk) and [ETHDenver sponsor awards](https://ethereumdenver.medium.com/ethdenver-2023-track-and-bounty-winners-1d9cbeda1dc8) | Send tokens by link. | A collection link asks someone to pay; a claim link conveys access to funds. Do not mix them. |
| [Request Finance](https://www.requestfinance.com/) | Invoices, approvals and payment history. | Let creators reconcile a link with its receipt instead of checking wallet balances manually. |
| [AllScale](https://www.allscale.io/products/invoice) | Account-free invoice payment and passkey access. | Avoid requiring a Novo account just to view terms. Wallet authorization is still needed to pay. |
| [0xSplits](https://splits.org/blog/0xsplits-the-splits-protocol/) | Reusable shares across recipients. | Save a team once and freeze a copy of its shares for each published quote. |
| [Superfluid](https://superfluid.org/) | Continuous value accrual over time. | Streaming is not a deadline or a discount. It needs a different accounting model. |

## Existing alternatives and pricing

[PayBeam](https://devpost.com/software/paybeam) describes invoices and splits on Stellar. [StellarSplit](https://github.com/Stellar-split) describes multiple contributors, deadlines and USDC routing. [PromptHash](https://github.com/Obiajulu-gif/Prompt-Hash-Stellar) combines paid digital access and a seller/platform split. [Stripe Connect](https://docs.stripe.com/connect/separate-charges-and-transfers) also supports multiple recipients without blockchain.

As observed on 2026-12-18, [LockDrop](https://lockdrop.co/) advertises a 2% fee for protected downloads; [PayRequest](https://payrequest.io/features/usdc-payment-link) advertises 2% capped at €25 for USDC checkout. These are different services, not evidence of willingness to pay for Novo. The strongest baseline to beat is an ordinary transfer plus a spreadsheet.

## Stellar feasibility

- [Classic transactions](https://developers.stellar.org/docs/learn/fundamentals/transactions/operations-and-transactions) already support atomic operations and time bounds. The proposed contract adds shared single-use state across independent attempts and validates the price against [ledger time](https://docs.rs/soroban-sdk/latest/soroban_sdk/ledger/struct.Ledger.html).
- [Stellar Asset Contract](https://developers.stellar.org/docs/tokens/stellar-asset-contract) documents trustline constraints. A recipient unable to receive the asset can block the whole split. [Resource and inclusion fees](https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering) need measurement; do not promise fixed cost or latency.
- [Trustless Work, Nov 27](https://www.trustlesswork.com/escrow-times/dev-update-cctp-cross-chain-payouts) documents outbound CCTP payouts in V2 Testnet beta. [Dec 10 update](https://www.trustlesswork.com/escrow-times/news-scf-third-tranche) describes composing inbound transfers. Neither establishes turnkey production funding for Novo.
- A deadline can change eligibility, but releasing held funds still needs an invocation. File access likewise needs a recoverable delivery service. Neither follows from a successful transfer alone.

## Pilot proposal

Recruit five small creative teams that already receive stablecoins. Interview the person who invoices, a collaborator and a paying client separately. Ask each to reconstruct their last job without sharing credentials or private client records.

1. Compare manual payout steps and time with a Testnet quote. Ask each participant to predict both price outcomes before signing.
2. Observe wallet compatibility, failed transfers, receipt reconciliation and whether a second project reuses a split. Record attempted and completed payments separately.
3. If clients refuse to pay before approval, test funded milestones instead. If onboarding is the main blocker, address wallet access before adding rules. Ask who would pay for Novo and why.

A 30-day experiment fits the typical [Instawards sprint](https://stellar.gitbook.io/scf-handbook/scf-awards/instawards/official-rules). [SCF tracks](https://stellar.org/blog/ecosystem/introducing-scf-v7) are possible funding routes, not evidence of eligibility or demand.
