# State transitions and recovery

Separate business state from transaction attempts. A browser timeout cannot cancel a link, confirm funding or start a second payout.

## Direct request

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Open: authorized publication confirmed
  Open --> Paid: distribution confirmed
  Open --> Cancelled: creator cancellation confirmed
  Open --> Expired: deadline reached while unpaid
```

Paid, cancelled and expired are terminal. Derive expiry from ledger time, not a local timer. If evidence is stale, show verification pending until the ledger order is known. A payment confirmed before expiry still wins if the worker learns about it later.

## Protected agreement and milestone

An agreement moves from draft to accepted to awaiting funds. Activate only after exact funding and role verification. Unexpected deposits require reconciliation, not automatic refunds. Close only after every milestone is terminal and principal balances reconcile.

```mermaid
stateDiagram-v2
  [*] --> Ready: funding verified
  Ready --> Review: complete evidence
  Review --> Changes: valid request with allowance
  Changes --> Review: new version
  Review --> Overdue: 168 hours without action
  Review --> Approved: client accepts
  Overdue --> Approved: late approval
  Approved --> Released: verified payout
  Ready --> Disputed: confirmed dispute
  Review --> Disputed: confirmed dispute
  Changes --> Disputed: confirmed dispute
  Overdue --> Disputed: confirmed dispute
  Approved --> Disputed: confirmed dispute
  Disputed --> Resolved: verified allocation
```

Each dispute edge requires an authorized party and a funded, unreleased milestone. While a dispute is pending, suspend conflicting actions in Novo. If release confirms first, use the ledger outcome. Neither a missed deadline nor resolver inactivity reallocates funds. See [review policy](adr/0013-milestone-review.md).

## Attempt lifecycle

| Observation | User-facing action | Recovery |
| --- | --- | --- |
| Wallet declines before signing | Return to review | No submission or financial movement |
| Signed and ready | Show pending | Persist identity and hash before sending |
| Timeout or not found | Show status check, not Pay again | Reconcile by hash and business state; absence alone proves nothing |
| Confirmed failure | Explain failure | Recheck terms, simulate and obtain a new signature |
| Verified success | Show evidence for the actual operation | Apply once; acknowledge funding separately from release |
| Missing history or inconsistent totals | Mark unresolved | Block conflicting actions until verified backfill or explicit reconciliation |

A fresh attempt after uncertainty requires proof that the prior transaction can no longer execute and no matching movement settled. Never infer that proof solely from a local clock.
