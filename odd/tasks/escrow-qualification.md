# Escrow qualification · Increment 4

Branch `feat/escrow-qualification` from `943835f` · direct pinned Trustless Work V2 WASM (`3d9241655390f03c80536a2ef29dc350fb6c50f4d29dec380c366ab7ec24263c`), Circle Testnet USDC (`GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` / SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`).

## Specs

- S1. Configurable `novo-escrow-release` and `novo-escrow-resolution` route contracts matching the live Trustless Work V2 Testnet ABI, enforcing distinct roles, immutable 2–16 milestone allocations (`1–16` unique recipients totaling `10,000` bps each), overflow-safe rounding, exact expected-net guards, zero residual balance, atomic rollback on failure, and excess-fund return to client (`ADR-0015`, `escrow-milestones`).
- S2. Live Testnet Circle USDC qualification against the pinned Trustless Work V2 WASM covering checklist items 1–4, 6, and 7 from `docs/research-mvp.md`, recorded with redacted ledger evidence in `docs/testnet-evidence.md`.
- S3. Protected checkout remains disabled until checklist item 5 (named independent resolver, arbitration policy, and lock-risk exit) is accepted.

## Tasks

- T1 · S1 · verified (33/33 Rust tests; release 8,591 B, resolution 10,179 B) · inline · Configurable `contracts/escrow-release` and `contracts/escrow-resolution` contracts, unit/auth/rollback tests, and optimized WASM builds (`< 128 KB`).
- T2 · S2 · verified (Escrow A & B live on Testnet, exact stroop deltas) · inline · Live Testnet Circle USDC deployment and qualification rehearsal for Checks 1–4, 6, and 7 (authorized by user).
- T3 · S3 · verified (Check 5 kept open, protected checkout disabled) · inline · Updated `docs/testnet-evidence.md` and recorded open Check 5 gate before starting Increment 5.

## Log

- L0. Verified live Trustless Work V2 ABI on Testnet (`CA5EZMDTKXIXDFK4D5YP4ZXKHRN2KVZKF5PSCAS353ZE4E4TGUUSYVRH`) with `stellar 30.1.0`; user selected pinned WASM qualification over the hosted REST API.
- L1. T1 verified: added `novo-escrow-release` (`8,591` B, SHA-256 `0e402fe5f8ef83cfe45174f00a75cd0d0dac50acea2f5b82aadcadb42789fd79`, `12/12` tests) and `novo-escrow-resolution` (`10,179` B, SHA-256 `0b03e8dbdeca60a892e961222f19e9094e66121202d89a36a942152466e28c99`, `9/9` tests). Existing `novo-settlement` stayed green (`12/12` tests) and byte-identical (`10,017` B, `eb3e79d43e816ed9332e65e084d5d364f79e0930d26c860387700580d36abc96`). Local branch commit only; live Testnet deployment awaits user authorization.
- L2. T2 verified: uploaded both route WASMs (`228030d9...`, `e08222cc...`), created 3 `--secure-store` role accounts (`resolver`, `fee`, `notrust`), and completed live Circle Testnet USDC qualification on Escrow A (`CA4N6S33...`, partial/full/excess deposit, 70/30 release, creator dispute offline, 60/40 partial refund, excess return; fee sink `126,000` stroops, all contracts `0`) and Escrow B (`CAICF7VI...`, missing-trustline rollback `#13` + retry release, approved-unreleased dispute, 100% refund skipping team transfers; cumulative fee sink `156,000` stroops, all contracts `0`). Verified post-funding immutability (`manage_milestones` `#47`, `update_escrow` `#9` on roles/fee/trustline/title, and silent preservation of `milestones.receiver`).
- L3. T3 verified: recorded Experiment 3 in `docs/testnet-evidence.md` with honest note on `--send=no` auth simulation (unit tests enforce `MockAuth`). Check 5 (resolver governance, SLA, lock-risk exit) remains open; protected checkout stays disabled.
- L4. Check 5 Testnet pilot policy accepted in `docs/adr/0017-pilot-resolver-governance.md` (dedicated 2-of-3 multisig operator, `0 USDC`, `72` business-hour SLA, disclosed lock risk). Updated ADR-0012/0015 to accepted for Testnet pilot; protected checkout stays disabled pending live Testnet 2-of-3 multisig exit-path rehearsal and Increment 5.
- L5. Check 5 exit-path proof verified live on Testnet (Experiment 4, Escrow C `CCRJMHDD...`, multisig resolver `GAR2WCLT...`, thresholds `2/2/2`): same assembled Soroban tx `84605469...` failed with `TxBadAuth` at `1-of-3` (`0` deltas, `resolved=false`) and succeeded at `2-of-3` with master offline (`cosigner2 + backup3`, ledger `6354022`, exact USDC deltas, `Resolution C` `0`, fee sink `159,000` stroops). Protected checkout remains disabled until Increment 5 delivers UI, evidence handling and funding disclosures.
