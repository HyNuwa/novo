# Pilot threat model and test plan

**Stop condition:** an unauthorized movement, duplicate payment, unexplained balance, evidence disclosure or unknown deployment blocks the affected flow. These are planned checks, not passing results.

## Assets and trust assumptions

Protect wallet authority, agreed recipients, locked funds, private evidence and receipt integrity. Treat URLs, browser input, provider responses, callbacks and duplicate events as untrusted. The user controls wallet keys. The independent resolver can allocate disputed principal; its availability and conduct remain explicit risks.

| Threat or failure | Required control | Proof before pilot |
| --- | --- | --- |
| Replayed login or leaked invitation | One-use account/domain/network challenges and participant checks | Replay a consumed challenge and open an invitation with a different account; neither exposes private data |
| Substituted contract or transfer | Verify deployment, asset, invocation, authorization and destinations before signing | Alter one field in a prepared fixture; no wallet prompt |
| Duplicate or stale payment | Atomic consumption, exact price and expiry | Race two payers and cancellation; no more than one distribution |
| Unreceivable split | Preflight and atomic transfer | Reject one recipient and verify every payment balance and link state, accounting separately for network fees |
| Protected payout failure | Bind both routes to the frozen milestone | On release and resolution, fail the last credit and verify rollback of principal, fees and terminal state. On success verify each balance delta and no residual attributable to this milestone, even with pre-existing balances. |
| Lost or duplicated observations | Durable cursor, idempotent projection and backfill | Restart between submission and receipt; replay twice, then simulate missing history |
| Review abuse or unavailable signer | Versioned evidence, finite revisions, independent dispute path | Advance a controlled clock to the exact deadline and test both dispute entry points |
| Incorrect fees or resolution | Verify gross allocation, actual credits and fee recipients | Replay the [observed fixture](testnet-evidence.md) and compare integer totals; reject unknown conventions |
| Evidence leak | Per-participant access, private references and redacted logs | Check a forwarded URL, expired access and a resolver attempting an unrelated milestone |
| Team data leak | Filter fields on the server by resource and verified role | Compare public, administrator and collaborator responses for the same split, including cached pages and receipts. Switch accounts and verify no private labels survive. |
| Archived state or provider change | Restore and reverify before signing | Paid links remain spent; changed code blocks new signing without hiding existing obligations |

## Verification layers

1. **Domain:** share fixed quote and fee examples across preview and settlement tests. Include minimum units, overflow, ties, cutoff minus one second, cutoff, expiry and zero revisions.
2. **Contract:** exercise real authorization requirements and conservation across valid and rejected calls. Verify all affected balances, terminal markers and events.
3. **Integration:** use isolated PostgreSQL data, wallet fixtures and provider responses. Test retries, recovery after interrupted writes and access to another workspace.
4. **Browser:** rehearse [both journeys](experience.md) on desktop and mobile, including wallet rejection, delayed confirmation and keyboard navigation.
5. **Testnet:** use fresh identities, no real funds, the selected asset and pinned deployments. Record ledger, transaction, signer role, gross/net deltas and residual balance per case. Redact personal data and never save credentials.

For each increment record scenario, environment, expected result, observed outcome and evidence link. Separate skipped checks from failures. See [OpenSpec index](README.md) and [remaining provider checks](research-mvp.md).
