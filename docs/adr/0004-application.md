# 0004 · Use a modular application and a separate contract

Accepted · 2026-12-18 · [Related specification](../../openspec/specs/checkout/spec.md) · [Stack](0016-application-stack.md)

Keep a TypeScript web client, server and reconciliation worker in one repository with explicit boundaries for quotes, agreements, wallet requests and evidence. Use Rust for the direct Stellar contract.

## Trade-off

Separate services would add deployment and retry boundaries before the pilot measures load. A shared repository does not grant the browser access to provider credentials or database writes. Keep wallet signing outside server modules.
