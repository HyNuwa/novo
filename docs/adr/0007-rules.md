# 0007 · Use two constrained payment presets

Proposed · 2026-12-18 · [Related specification](../../openspec/specs/payment-rules/spec.md)

Model direct and protected terms as distinct immutable variants. Snapshot exact asset units and absolute timestamps at publication or agreement acceptance. Reuse versioned pricing examples across the client and contract tests.

## Rule engine v1

Start with a payment mode, not an empty workflow canvas. The creator supplies values, not executable code or a custom execution order. The [rule specification](../../openspec/specs/payment-rules/spec.md) owns the compatibility matrix and examples.

1. **Compose:** collect the required fields for the selected mode. Optional controls reveal their parameters only when selected. Identify every conflict before the creator commits.
2. **Preview:** normalize exact amounts, addresses and times. Produce either field-specific errors or a financial summary of every possible price window or milestone. A preview never reserves a price or transfers funds.
3. **Commit:** freeze the rule version, mode, network, asset identity and normalized financial terms. Keep private review evidence and internal team labels outside the public contract. A saved team or template is not a live reference.
4. **Execute:** the direct contract independently checks eligibility and computes the distribution. Protected operations use the verified escrow adapter and the relevant role's authorization. Novo's review timer controls reminders, not the provider's release authority.
5. **Reconcile:** compare verified movements with the authorized terms. Surface discrepancies for review instead of treating a wallet callback or a matching total alone as proof.

## Design precedents

[BUFI](https://chain.link/hackathon/winners/ai-financial-workspace-legos-ghost-privacy) illustrates milestone templates, [MoonPay Commerce](https://support.moonpay.com/en/articles/466267-moonpay-commerce-faqs) groups settings by payment type, and [0xSplits](https://splits.org/blog/0xsplits-the-splits-protocol/) routes funds by preset shares. The two modes and constraints are Novo proposals, not claims about those products.

## Trade-off

A general rule language permits contradictions such as changing principal after funding. Reject unknown combinations. Fix the rule version for existing links instead of reinterpreting them when templates change.

For the pilot, use one explicit early price instead of stacking percentage discounts or late fees. This gives the payer an exact amount in each window.

## Protected splits · scope accepted, integration proposed

Each milestone may have its own team split. Distribution is automatic **on authorized release**, not on approval or timeout. Apply the frozen proportions to the team's net proceeds only. The resolver decides the client/team allocation, not the team's internal proportions.

The Trustless Work V2 [milestone type](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar/blob/multi-release-develop-v2/contracts/escrow/src/storage/types.rs#L82-L93) has one receiver. The [dispute allocation map](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar/blob/multi-release-develop-v2/contracts/escrow/src/contract.rs#L340-L350) does not establish multi-recipient support for ordinary releases. The [first experiment](../testnet-evidence.md) used a single provider; the second demonstrated fixed team payouts in test XLM.

Qualify the [separate release and resolution routes](0015-protected-splits.md) for atomic distribution. A transfer to a contract address alone is not evidence of onward distribution. Reject a design that requires a later manual transfer or lets a direct provider call strand or redirect funds. Keep multi-recipient funding disabled until [qualification](../research-mvp.md) succeeds.
