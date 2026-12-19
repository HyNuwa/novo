# MVP investigation | 2026-12-18

**Finding:** One link can start two different commitments. In direct mode the payer authorizes a distribution now. In protected mode the client authorizes a deposit, then reviews work before releasing funds. A single "paid" flag misrepresents the second flow.

This follow-up to the [market study](research.md) compares documented behavior, not audited implementations. No customer interviews, provider credentials or live funds were used.

## Five product comparisons

| Source | Evidence | Novo choice and validation |
| --- | --- | --- |
| [BUFI](https://chain.link/hackathon/winners/ai-financial-workspace-legos-ghost-privacy) | The project describes visual agreements with milestones, schedules and signers. It does not establish which rule combinations are safe. | Offer two presets. Ask a creator to explain the financial result before publishing. Never silently discard a split on mode change. |
| [MoonPay Commerce FAQ](https://support.moonpay.com/en/articles/466267-moonpay-commerce-faqs) | Distinguishes payment links from single-use charges and directs refund requests to merchants. | Test one-use quotes, cancellation before payment and a clear post-payment boundary. Do not imply a split is reversible. |
| [Smart Invoice](https://www.smartinvoice.xyz/) | Clients can fund individual milestones and an arbitrator can resolve disputes. | Show held versus released. Our upfront funding proposal requires more client liquidity; test whether that prevents adoption. |
| [AllScale](https://www.allscale.io/products/invoice) | Advertises passkeys and payment without creating an account. | Keep direct checkout public. Measure wallet drop-off separately; an account-free page does not remove the need for authorization. |
| [Request Finance](https://help.request.finance/en/articles/9909205-what-does-my-client-see-when-they-receive-an-invoice-from-me) | Registered clients see bills; manual sharing opens a payment page; other clients can receive email. | Begin with a private activity feed and a shareable link. Measure missed reviews before adding external messages. |

## What happens when a client disappears?

| Reference | Evidence | Decision for Novo |
| --- | --- | --- |
| [BUFI, Chainlink](https://chain.link/hackathon/winners/ai-financial-workspace-legos-ghost-privacy) and [team submission](https://devpost.com/software/kawaii-punks) | The team describes checking deliverables against contract criteria and pausing on ambiguous evidence. | Capture criteria and versioned evidence, not automated judgments. |
| [Smart Invoice escrow source](https://github.com/SmartInvoiceXYZ/smart-invoice/blob/01a012c464264e7b97b7099b016e51dec97660b4/apps/contracts/contracts/SmartInvoiceEscrow.sol#L320-L456) | Either party can lock funds before termination. After the cutoff, unlocked funds can be withdrawn for the client. | Make the dispute path visible before any provider cutoff. Do not confuse a review deadline with a refund deadline. |
| [Upwork fixed-price review](https://support.upwork.com/hc/en-us/articles/211063718-How-payments-for-milestones-and-fixed-price-contracts-work) | Formal submission starts a 14-day window, reset on resubmission, with automatic release after silence. | Borrow the formal trigger and reset, not the automatic payout. Seven days is Novo's pilot policy, not a measured optimum. |
| [Trustless Work role matrix](https://docs.trustlesswork.com/trustless-work/introduction/technology-overview) | The service provider and approver can raise disputes; separate roles resolve and release. | Verify rights at every relevant milestone state, not just at deployment. |

## Stellar constraints

| Reference | Design consequence |
| --- | --- |
| [SEP-10](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0010.md) | Verify a short-lived, domain-bound wallet challenge for classic accounts. A login is not transaction consent. Passkey recovery and contract accounts need separate validation. |
| [Asset authorization](https://developers.stellar.org/docs/tokens/stellar-asset-contract) and [simulation](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/simulateTransaction) | Check recipient trustlines, exact asset and resource cost. Simulation is not a reservation; enforce terms again during execution. |
| [Network fees](https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering) | Separate token principal from network costs. Measure XLM friction before introducing a sponsor and its spending authority. |
| [Storage lifetime](https://developers.stellar.org/docs/build/guides/archival/keep-data-alive) | Monitor contract and persistent record lifetimes. Restoration must preserve consumed identifiers. Business expiry cannot be implemented by losing a record. |
| [Event history](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents) and [transaction status](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) | Retention is bounded. Keep verified evidence independently and stop claiming completeness when a cursor falls outside the available window. |

## Trustless Work: integration evidence

- [REST overview](https://docs.trustlesswork.com/trustless-work/api-rest/introduction): the API prepares unsigned transactions for wallet signing. Neither an HTTP response nor an unsigned transaction proves finality. The API schema number does not identify deployed contract code.
- [Multi-release](https://docs.trustlesswork.com/trustless-work/api-rest/deploy-1) and [funding states](https://docs.trustlesswork.com/trustless-work/introduction/technology-overview/escrow-lifecycle/funding-phase): plan one upfront deposit. Partial balances are possible; multiple releases do not prove independently funded milestones.
- [Lifecycle](https://docs.trustlesswork.com/trustless-work/introduction/technology-overview/escrow-lifecycle) and [release schema](https://docs.trustlesswork.com/trustless-work/api-rest/deploy-1/release-funds): release identifies a signer, contract and milestone index. Balance, completion and dispute checks can block it. A timer alone cannot substitute for authorization.
- [Resolution schema](https://docs.trustlesswork.com/trustless-work/api-rest/deploy-1/resolving-disputes) describes post-fee amounts. The [isolated V2 contract run](testnet-evidence.md) instead accepted gross amounts and deducted fees. Do not reuse one interface's conventions for another without testing.

## Testnet evidence required before enabling protected checkout

Checks 1–4, 6 and 7 have [partial evidence](testnet-evidence.md); none is complete for the pilot deployment. Use disposable test accounts and a pinned test asset. Record network, provider revision, contract ID and code hash, relevant ledger references and redacted before/after balances. Never store seeds or bearer tokens.

1. Verify the exact deployment, role overlap, supported asset precision, fee basis, signer permissions and whether funded terms or receiver addresses remain mutable. Reject any mismatch before enabling the adapter.
2. Prove a 400/600 agreement from deposit through two releases. Compare actual gross, fees and net after each operation, including the second balance check. Test partial, duplicate, external and excess deposits and establish a recovery path before inviting users.
3. Try unauthorized release, release without approval, duplicate release, both parties opening disputes, release during dispute, and an altered destination outside Novo. A UI restriction alone is not contract protection.
4. Resolve the second milestone with a partial refund. Verify prior payouts survive and test fee rounding, rejected distributions, provider outage and recovery after a missed event.
5. Confirm who accepts the resolver role, how evidence is handled, response expectations, and what happens if a signer disappears. If no enforceable exit exists, disclose the lock risk and block the pilot pending a decision.
6. With the client offline, test creator-initiated disputes before approval and after approval without release. Check any provider cutoff against the full revision schedule, including resubmissions. Verify resolution without another client signature and that an overdue timer alone moves no funds.

7. **Team payouts — fixed XLM prototype only.** Verify a contract receiver on the selected deployment. Exercise normal release and disputed partial return with different team splits. Verify the actual final credits, no residual funds for the settled milestone, no duplicate payout and complete rollback on recipient failure. Check every available release path, including direct invocation outside Novo, for bypass of the agreed distribution. If unsupported, block team funding before deposit.

Do not replace failed escrow with direct payment. No unattended release, unilateral withdrawal, mainnet deployment or guaranteed fee rate is assumed.
