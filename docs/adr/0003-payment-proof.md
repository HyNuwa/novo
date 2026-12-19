# 0003 · Derive receipts from verified settlement, not checkout callbacks

Proposed · 2026-12-18 · [Tracking spec](../../openspec/specs/payment-tracking/spec.md)

The direct contract or verified escrow owns financial state. Distinguish deposit, approval, payout and refund events; approval alone is not evidence of payment. Novo keeps a rebuildable history for the dashboard and verifies a matching settlement before issuing a receipt; browser redirects and wallet callbacks are only hints.

## Alternatives and consequences

Trusting a submitted hash would be simpler, but a successful unrelated transfer could be presented as proof. Reading only recent RPC history would leave older receipts dependent on provider retention.

Store a durable reference to the verified transaction and settlement record and reconcile missed events idempotently. Plan an archival recovery source before production. A delayed index may delay a receipt but must never permit a second payment.

Keep names, emails, private notes and file locations off the public ledger. Addresses, amounts and distributions may still be observable; warn creators before publication. A link is not authorization to read private customer records.

Reference: [Stellar RPC transaction status](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction).
