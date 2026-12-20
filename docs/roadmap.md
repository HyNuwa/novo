# Delivery roadmap

**Current increment:** [local foundations](local-development.md). Local [direct settlement](../packages/domain/README.md) examples are simulations, not proof of on-chain execution. [Scope codes](scope.md) map to [OpenSpec](README.md).

| Increment | Depends on | Deliverable and acceptance test |
| --- | --- | --- |
| 0 · Local direct rules | None | Start with failing deterministic tests. For a 70/30 quote, expect 315/135 on 450 before cutoff and 350/150 on 500 at cutoff. Reject stale authorization, exact expiry, cancellation and replay. Verify integer remainder and failed-credit rollback without a wallet or network. |
| 1 · Foundations | 0 | Reproducible local web, worker, database and contract tests. A1/A2/F4: verify identity, refuse wrong networks and isolate workspace access. |
| 2 · Direct checkout | 1 | Q1–Q5/P1–P3/F3: publish a timed quote, pay a saved split, recover a dropped response and verify exact credits. Reject cancellation races, replay and stale prices. |
| 3 · Reconciliation | 2 | F1–F4: rebuild history from verified evidence, identify a retention gap and deliver one notification per event. Test personal versus team income. |
| 4 · Escrow qualification | 1; can run alongside 2–3 | Repeat the [provider checklist](research-mvp.md) with the chosen asset and integration. Prove normal release, disputes and recovery. Keep this mode disabled if any critical case fails. |
| 5 · Protected checkout | 3 and 4 | E1–E6: demonstrate deposit, revision, approval, a team release and a disputed milestone with a different split and partial return. Test resolver absence and elapsed review time. |
| 6 · Pilot | 5 | Run the [verification plan](verification.md) and scorecard with invited teams. Report failures and decide whether to iterate. A direct-only usability study may run earlier but does not qualify the full MVP. |

The [application stack](adr/0016-application-stack.md) is accepted. Integration checks remain pending.

## Decision register

| Before | Open decision | Evidence to close it |
| --- | --- | --- |
| Hosted integration | Hosting for web, worker and PostgreSQL | Demonstrate independent worker restart and database recovery. |
| Wallet integration | Wallet coverage, recipient cap, Testnet asset issuer and contract | On desktop and mobile, test SEP-10 login, guest payment without login, protected role checks, signing rejection and session invalidation. Verify worker and database recovery separately. |
| Testnet deployment | Deployment pins, state retention and [fee policy](adr/0009-fees.md) | Rehearse restoration, block unknown code and verify fee disclosure before signing. |
| Escrow funding | Who will arbitrate, at what cost, and what if unavailable? | Closed for Testnet pilot in [ADR-0017](adr/0017-pilot-resolver-governance.md) and [Experiment 4](testnet-evidence.md) (dedicated 2-of-3 multisig operator, `0 USDC`, `72h` SLA, disclosed lock risk, live `1-of-3` `TxBadAuth` + `2-of-3` backup recovery proven); protected checkout UI/disclosures remain in Increment 5. |
| Evidence collection | Where will private submissions live and for how long? | Access, revocation, retention and deletion tests covering active disputes. |
| Any real-money use | Separate production review | Security review, operational ownership, legal assessment and explicit authorization. Not a pilot milestone. |

At each increment, refine only the affected scenarios, record durable trade-offs in ADRs, run the checks and link evidence. A proposed ADR is not an approval.
