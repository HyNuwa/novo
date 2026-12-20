# Novo direct settlement · Testnet candidate

**Instance verified on Testnet; checkout disabled.** This record is not an authorization to sign or publish links.

## Testnet installation · 2026-12-20 UTC

- Source commit `5b89ac8`. Upload transaction `c479f563775934e933c946e01815be7327b329bcab5db023b69ce41dc6f48c4a` succeeded at ledger 6341716. The returned envelope matched the transaction hash, dedicated test source and single operation.
- Signed fee ceiling: 73,610,760 stroops (73,610,660 resource estimate plus 100 inclusion). Actual fee: 64,007,967 stroops. No Novo fee.
- The code entry at the SHA-256 below matched all 10,017 local bytes. Observed live-until ledger: 6462675. Recheck before separately simulating instance creation. The upload did not call the constructor.

## Testnet instance · 2026-12-20 UTC

- Contract ID: `CBJ33LM3DCYJHM5ECKZWGTQTLNSPTSNOLE63W2JGFQUCCYI7L5PRK4BV`.
- Creation transaction `d058d4a74c9ef44476e4155b569a0be9e91c9faf52701012a4648de812848680` succeeded at ledger 6341786. The returned envelope matched the signed single creation operation. The public deployer is the transaction source. Salt: SHA-256 of the UTF-8 string `novo:direct:testnet:v1:` followed by the lowercase Wasm digest in hex.
- Signed ceiling: 183,416 stroops (183,316 resources plus 100 inclusion). Charged: 155,793 stroops. No Novo fee.
- At ledger 6341789 the instance executable matched the pinned Wasm digest, storage held the constructor's Testnet USDC SAC and LastId 0, and an unsigned simulation of `version()` returned 1. Instance live-until ledger: 6462745. These checks do not establish payment readiness.

## Local evidence

| Field | Expected value |
| --- | --- |
| Contract source | Base `a835807` with `src/lib.rs` Git blob `bed97518ddb1e56021329a826a1dd48deafd4634` |
| Build | Rust 1.100.1, Stellar CLI 30.1.0, committed Cargo.lock |
| Artifact | `contracts/target/wasm32v1-none/release/novo_settlement.wasm` |
| Optimized bytes | 10017 |
| SHA-256 | `eb3e79d43e816ed9332e65e084d5d364f79e0930d26c860387700580d36abc96` |
| Wasm environment / application interface | Protocol 30 / version 1 |
| Constructor | `__constructor(asset: Address)` |
| Entry points | Read: `version`, `link`. Write: `publish`, `pay`, `cancel`. |

Seven native tests and five optimized Wasm readiness tests passed locally. Repeat after any source, lockfile or toolchain change. Reject mismatches; do not silently update the expected hash.

## Intended network and asset

| Field | Expected value |
| --- | --- |
| [Stellar Testnet](https://developers.stellar.org/docs/networks) | `Test SDF Network ; September 2015` |
| Public RPC | `https://soroban-testnet.stellar.org` |
| [Circle Testnet USDC issuer](https://developers.circle.com/stablecoins/usdc-contract-addresses) | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` |
| Constructor asset: USDC Stellar Asset Contract (SAC) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |

The Stellar CLI and JS SDK independently derived the same SAC address offline. This does not prove a live deployment. The SAC is neither the Novo address nor the issuer account.

## Readiness evidence · 2026-12-20 UTC

**Hold public rollout.** Both the two-recipient and sixteen-recipient Testnet rehearsals succeeded. The local retention monitor is implemented, but live operator activation remains outstanding before checkout enablement. The following RPC baseline predates this build.

- Anonymous read-only RPC: healthy Testnet, protocol 30. Ledger 6341091 returned the pinned SAC with native Stellar asset executable, matching USDC issuer and symbol, seven decimals and live-until ledger 9281229. This is a point-in-time observation, not ongoing availability.
- Ledger 6341129: transaction limits included 400,000,000 instructions, 41,943,040 memory bytes, 200 disk reads, 200 writes, 132,096 write bytes and 16,384 event bytes. Minimum persistent TTL was 120,960 ledgers. Query fresh settings before signing.
- Local SDK automatic restoration: advanced ledger sequence beyond both terminal entries' TTL without advancing the clock beyond quote expiry. Both entries incurred restoration rent bumps, renewed their TTL, retained terms and terminal state, rejected retries and preserved balances. The next ID followed the cancelled ID. This is not a live network restoration.
- Local SAC with funded classic accounts: omitting the second trustline left the payer at 450, the first recipient and contract at zero and the link open. Creating the missing trustline allowed the same link to pay 315 and 135.

### Optimized Wasm measurements

Run from the repository root after building the pinned Wasm. With no environment variable these five tests use the native implementation instead.

```powershell
pnpm contracts:build
$env:NOVO_TEST_WASM = (Resolve-Path contracts/target/wasm32v1-none/release/novo_settlement.wasm).Path
cargo test --manifest-path contracts/Cargo.toml --offline --locked readiness -- --nocapture --test-threads=1
Remove-Item Env:NOVO_TEST_WASM
```

Each sample uses a fresh local environment, mocked authorization, classic accounts with trustlines, a 500 base price and a 450 early payment at seven decimals. SDK fee estimates in stroops use static SDK rates, not live Testnet prices. They omit transaction envelope costs and real signatures. **Do not display them as a quote.**

The capped candidate rejects 17 and 32 destinations at publication without creating a link. Accepted samples preserved order and settled the full price.

| Recipients | Publish estimate | Pay estimate | Pay instructions | Pay writes | Pay event bytes |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 2229457 | 2349765 | 1473138 | 4 | 244 |
| 2 | 2232068 | 2357693 | 1614961 | 5 | 488 |
| 4 | 2237287 | 2373550 | 1899637 | 7 | 976 |
| 8 | 2247732 | 2405273 | 2483689 | 11 | 1952 |
| 16 | 2268632 | 2468796 | 3758455 | 19 | 3904 |

### Historical measurements · uncapped a835807

| Recipients | Publish estimate | Pay estimate | Pay instructions | Pay writes | Pay event bytes |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 2229457 | 2349765 | 1473138 | 4 | 244 |
| 2 | 2232067 | 2357693 | 1614961 | 5 | 488 |
| 4 | 2237287 | 2373550 | 1899637 | 7 | 976 |
| 8 | 2247731 | 2405273 | 2483689 | 11 | 1952 |
| 16 | 2268631 | 2468796 | 3758455 | 19 | 3904 |
| 32 | 2310482 | 2595964 | 6479088 | 35 | 7808 |

Separate stress probes replacing the sample list with 48 or 64 each published, then hit `Budget, ExceededLimit` in the local host's authorization recording during payment. This does not establish a public network maximum. See [ADR-0002](../../docs/adr/0002-direct-settlement.md) for the pilot decision.

### First payment rehearsal · settled on Testnet

Payment transaction `ce866e9a41fc7914baa30b772f9bbbc98a0f0d428934bd4e7167474477d1a2cf` succeeded at ledger 6342071. The confirmed envelope matched the signed payment. The ceiling was 178,816 stroops (178,716 resources plus 100 inclusion); the network charged 152,829 stroops.

Link 1 returned Paid with the expected payer, timestamp 1797734011 and ordered credits of 6.30 and 2.70 USDC. The payer retained 11 of 20 USDC and the contract held zero. At ledger 6342073 an unsigned simulation of a new payment for 9 USDC returned Closed (contract error 3). The receipt, balances and payer sequence remained unchanged. No retry was broadcast.

Publication transaction `4091ccc98fd04f1a57df0fefc9e9f6fad178df213e7b858d8ced76a3c96ce570` succeeded at ledger 6341999. Signed ceiling: 462,417 stroops; charged: 398,790 stroops. An unsigned read of link 1 returned Open and exactly matched the authorized terms: 10 USDC base, 9 USDC before 2026-12-20 03:27:26 UTC, expiry 2026-12-21 02:27:26 UTC, creator first (70%) and collaborator second (30%). Observed USDC balances: 20, 0, 0 respectively for payer, creator and collaborator. Do not republish; recheck ledger time and state before payment.

The local `discounted_team_payment_settles_once_at_seven_decimals` test uses the pinned Wasm, mocked authorization and a local asset. The payer starts with 900 units so a second debit would be affordable. A second call returns `Closed` without changing balances or the receipt.

1. Use three disposable identities, separate from the deployer: payer, creator (70%) and collaborator (30%). Obtain authorization before creating or funding them. Verify XLM reserves and authorized trustlines with enough capacity for the pinned USDC. XLM alone cannot pay the quote. For the scaled rehearsal, verify 20 spendable test USDC from the Circle faucet; do not substitute a different issuer.
2. Complete retention and deployment checks before publication. For each write, simulate, disclose fees and obtain separate authorization. Use fresh ledger time and confirm the cutoff and expiry before signing. Publish 100,000,000 base units (10 USDC) with an early price of 90,000,000 (9 USDC) and ordered weights 7,000/3,000. Read the returned ID and verify the open terms.
3. Snapshot balances. Before cutoff, simulate payment for exactly 9 USDC. Stop on any mismatch or price change. After authorized settlement verify a paid receipt, payer delta −9 (11 remaining), creator +6.30, collaborator +2.70 and zero retained by Novo. Track XLM fees separately.
4. Simulate a fresh payment on the same ID with the same payer. Require contract error `Closed` (3), unchanged receipt and unchanged balances. Do not broadcast the retry.

### Sixteen-recipient boundary rehearsal · settled on Testnet

Payment transaction `0cc4a7880d77cac12d7e9433373a910d1d6c76b707cca48406128240fb05e057` succeeded at ledger 6343844. The signed ceiling was 453,516 stroops; the network charged 396,388 stroops.

Link 2 returned Paid with the expected payer, timestamp 1797742876 (`2026-12-20T05:01:16.000Z`), price 3.20 USDC (`32000000`), and sixteen ordered credits of 0.20 USDC (`2000000`) each. Verified USDC balances moved as follows: payer 11.00 to 7.80 (`-3.20`), creator 6.30 to 6.50 (`+0.20`), collaborator 2.70 to 2.90 (`+0.20`), fourteen disposable recipients 0.00 to 0.20 each (`+0.20`), and contract 0. An unsigned simulation of a duplicate payment for 3.20 USDC returned `Closed` (`Error(Contract, #3)`) while the payer still held 7.80 USDC; no retry was broadcast. At ledger 6343849, `inspectRetention` observed `lastId: 2` with zero issues and remaining TTLs of 118,896 (instance), 118,826 (code), 2,937,380 (USDC SAC), 119,109 (`link:1`), and 120,917 (`link:2`).

Publication transaction `eb3cb4f2d4956afcd8050aba96b6dac1f63c9d3a1eed197ee6e0a9e661892bbe` succeeded at ledger 6343807. Signed ceiling: 1,188,046 stroops; charged: 1,030,324 stroops. An unsigned read of link 2 returned Open and exactly matched the authorized terms: 4.00 USDC base, 3.20 USDC early before `2026-12-20T05:57:41.000Z`, expiry `2026-12-21T04:57:41.000Z`, and sixteen ordered unique recipients at 625 bps each (creator first, collaborator second, fourteen disposable accounts with authorized Testnet USDC trustlines funded at 0.00014 XLM total / 100 stroops each). An earlier publication boundary simulation confirmed 16 recipients accepted and 17 rejected on Testnet.

Pre-payment live Testnet simulation at ledger 6343821 measured 3,398,928 instructions, 3 read-only and 18 read-write footprint entries, 1,972 disk read bytes, 3,908 write bytes, and 50 events totaling 10,284 bytes (62.8% of Testnet's 16,384-byte event limit), confirming that the 16-recipient pilot cap leaves practical headroom on the live network.

### Retention responsibility

The Novo project owner accepted responsibility for monitoring and recovery during the Testnet pilot, with technical assistance on request. Checks remain manual until the monitor is running. The worker should check live-until ledgers for code, instance, SAC and retained links daily, alert below half the current minimum persistent TTL and escalate missing entries immediately. No monitor is running yet. Block signing until restored state, ID counter, code and asset are verified. Never recreate missing links or treat network resets as recoverable archival.

## Remaining gates

1. Sixteen-recipient publication and settlement are settled on Testnet (link 2; 17-recipient publication rejected in simulation). Activate the local retention monitor with operator credentials and repeat the [roadmap](../../docs/roadmap.md) checks before rollout.
2. Recheck RPC, code, instance, version and asset evidence before use. Stop on any mismatch or missing entry. Do not create a substitute asset. Keep checkout disabled pending independent verification.
3. For any future deployment use a separately authorized, disposable Testnet deployer, never the login signer or a user's wallet. Obtain explicit permission before funding it or sending any transaction. Simulate installation and creation separately; disclose network and resource fees before signing. No Novo fee. See [ADR-0009](../../docs/adr/0009-fees.md). Stop on uncertainty; reconcile before retrying.
