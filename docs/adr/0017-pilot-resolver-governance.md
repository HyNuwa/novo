# 0017 · Govern the Testnet pilot resolver with a 2-of-3 multisig

Accepted Testnet pilot policy · 2026-12-20 · [Escrow qualification](../testnet-evidence.md) · [Escrow specification](../../openspec/specs/escrow-milestones/spec.md)

## Decision

For the Stellar Testnet pilot (no real funds), Check 5 of the [provider checklist](../research-mvp.md) uses the following independent resolver policy:

- **Role holder:** A designated Novo Testnet pilot operator controlling a dedicated classic Stellar account disjoint from creator, client, recipients, admin/platform and the fee sink.
- **Custody and exit path:** Configure the resolver account as a **2-of-3 Stellar classic multisig** (`master_weight = 1`, operator co-signer weight `1`, cold backup signer weight `1`, thresholds `low/med/high = 2/2/2`). Soroban verifies classic multisig natively through `cfg.resolver.require_auth()` in `novo-escrow-resolution` with no contract changes.
- **Arbitration fee:** `0 USDC` for the Testnet pilot, kept distinct from Trustless Work's `0.3%` on-chain fee and Stellar XLM network fees per [ADR-0009](0009-fees.md).
- **Evidence scope, SLA and retention:** Resolver access is restricted to the disputed milestone's agreed acceptance criteria, versioned submissions and revision feedback (never unrelated milestones or private team labels). Target response SLA is **72 business hours**. Evidence is retained while the dispute is active and deleted after terminal closure.
- **Disclosed lock risk:** Because Trustless Work V2 freezes `dispute_resolvers` after funding (`Error(Contract, #9)` verified in Experiment 3), no unilateral on-chain exit exists if two or more multisig signers become unavailable. Before client funding, Novo must explicitly disclose this residual lock risk and the 2-of-3 signer policy.

## Scope boundary and remaining gate

This policy applies only to the Testnet pilot. It authorizes neither real-money custody nor Mainnet deployment. Protected checkout remains disabled until:

1. A live Testnet rehearsal proves the 2-of-3 multisig exit path on `novo-escrow-resolution` (`1-of-3` rejected; `2-of-3` recovery using the backup signer succeeding).
2. Increment 5 delivers protected checkout UI, evidence handling and funding disclosures behind an explicit gate.
