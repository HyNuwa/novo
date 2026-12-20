# Novo direct settlement · Testnet candidate

**Prepared locally, not deployed.** This is a candidate record, not an authorization to sign. There is no verified Novo contract ID yet. Do not load these values as an active checkout deployment.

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

Seven native tests and three optimized Wasm readiness tests passed locally. Repeat after any source, lockfile or toolchain change. Reject mismatches; do not silently update the expected hash.

## Intended network and asset

| Field | Expected value |
| --- | --- |
| [Stellar Testnet](https://developers.stellar.org/docs/networks) | `Test SDF Network ; September 2015` |
| Public RPC | `https://soroban-testnet.stellar.org` |
| [Circle Testnet USDC issuer](https://developers.circle.com/stablecoins/usdc-contract-addresses) | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` |
| Constructor asset: USDC Stellar Asset Contract (SAC) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |

The Stellar CLI and JS SDK independently derived the same SAC address offline. This does not prove a live deployment. The SAC is neither the Novo address nor the issuer account.

## Readiness evidence · 2026-12-20 UTC

**Hold deployment.** New direct links are capped at 16 destinations. Live simulation and retention ownership remain outstanding. RPC observations below predate this build.

- Anonymous read-only RPC: healthy Testnet, protocol 30. Ledger 6341091 returned the pinned SAC with native Stellar asset executable, matching USDC issuer and symbol, seven decimals and live-until ledger 9281229. This is a point-in-time observation, not ongoing availability.
- Ledger 6341129: transaction limits included 400,000,000 instructions, 41,943,040 memory bytes, 200 disk reads, 200 writes, 132,096 write bytes and 16,384 event bytes. Minimum persistent TTL was 120,960 ledgers. Query fresh settings before signing.
- Local SDK automatic restoration: advanced ledger sequence beyond both terminal entries' TTL without advancing the clock beyond quote expiry. Both entries incurred restoration rent bumps, renewed their TTL, retained terms and terminal state, rejected retries and preserved balances. The next ID followed the cancelled ID. This is not a live network restoration.
- Local SAC with funded classic accounts: omitting the second trustline left the payer at 450, the first recipient and contract at zero and the link open. Creating the missing trustline allowed the same link to pay 315 and 135.

### Optimized Wasm measurements

Run from the repository root after building the pinned Wasm. With no environment variable these three tests use the native implementation instead.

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

### Retention responsibility

The proposed pilot operator owns recovery; assign a named operator before enabling publication. The worker should check live-until ledgers for code, instance, SAC and retained links daily, alert below half the current minimum persistent TTL and escalate missing entries immediately. No monitor is running yet. Block signing until restored state, ID counter, code and asset are verified. Never recreate missing links or treat network resets as recoverable archival.

## Remaining gates

1. Assign retention responsibilities and simulate the 16-recipient boundary before rollout. Repeat the [roadmap](../../docs/roadmap.md) checks against the resulting artifact.
2. Recheck RPC and asset evidence before deployment. Stop on any mismatch or missing instance. Do not create a substitute asset.
3. Use a separately authorized, disposable Testnet deployer, never the login signer or a user's wallet. Obtain explicit permission before funding it or sending any transaction. Simulate installation and creation separately; disclose network and resource fees before signing. No Novo fee. See [ADR-0009](../../docs/adr/0009-fees.md).
4. After confirmed installation and creation, record the public deployer, transaction references, ledger numbers, constructor argument and resulting Novo contract ID. Verify the instance executable hash, network, constructor evidence and version against this record. Keep checkout disabled until independently verified. Stop on uncertainty; reconcile before retrying.
