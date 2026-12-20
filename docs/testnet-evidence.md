# Escrow experiments

## Experiment 1 · Dispute entry · 2026-12-18

The service provider opened both disputes without a client signature. The resolver settled both independently. This was a direct SDK call to an isolated instance on Stellar Testnet, not the hosted API, a vendor-managed deployment or an application test.

## Fixture

- [Contract](https://stellar.expert/explorer/testnet/contract/CDDRL2XMDNXSOWFHCO7CABJQX4KWGAYTIBP6KMWFY2SOAEAEDCTV2KLF): `CDDRL2XMDNXSOWFHCO7CABJQX4KWGAYTIBP6KMWFY2SOAEAEDCTV2KLF`.
- WASM SHA-256: `3d9241655390f03c80536a2ef29dc350fb6c50f4d29dec380c366ab7ec24263c`. Selected from the [indexer list](https://github.com/Trustless-Work/trustlesswork-indexer-go/blob/main/docker-compose.yml#L102-L103), identified by multi-release V2 interface and verified against deployed bytes.
- Four disposable accounts: provider/receiver, client/approver/release signer, independent resolver, administrator/platform/test fee recipient. Approval target one. Zero platform fee. Native test XLM, seven decimal places.

## Observations

| Ledger | Confirmed action | Result |
| --- | --- | --- |
| 6321608–09 | [Deploy](https://stellar.expert/explorer/testnet/tx/b678efbccb130c6d3f1455f844a3ae6bd9f0984d4f43cfd630e159295a48fc59) and [initialize](https://stellar.expert/explorer/testnet/tx/12982b17991a5cd44159a3befa4ee8a422cea3e6f0dea2665d3e9bb44ac9dd25) | Two milestones: 4 and 6 XLM. |
| 6321612–14 | [Fund](https://stellar.expert/explorer/testnet/tx/7ccaa9211e1697cdecaebe039278bc70bb030cc9ffdd5eead7b77eadbf1bb9de), [deliver both](https://stellar.expert/explorer/testnet/tx/d19658d816b365db21cc40f4570501b2cf68533ed6c00ff2b5622bde8437572d), [approve second](https://stellar.expert/explorer/testnet/tx/6a2d2ddc9a96fd6d2381bbfbbab1c6637ba4f40621ce11dcc3fce665a1e44f65) | 10 held. Neither released. |
| 6321617 | [Dispute first](https://stellar.expert/explorer/testnet/tx/d9273ecd45173d0c18882a99281876e6a67a42b380063dcdf450c7f7a2cc801b) | Zero approvals; provider signature only. |
| 6321618 | [Dispute second](https://stellar.expert/explorer/testnet/tx/2fb451df87e0ad50e9db87b7ed14db2beb2e6966d92ee6c71f3a8f710be5a1d7) | One approval; provider signature only. Both disputed, 10 still held. |
| 6321626 | [Resolve first](https://stellar.expert/explorer/testnet/tx/8846870c7be77cecd2de0abf4c72bb4af13162875d9b016a1088f11afd92b881) | Resolver alone allocated 4 gross to provider; 6 held. |
| 6321627 | [Resolve second](https://stellar.expert/explorer/testnet/tx/690e6f60314f3b9f99bcc3d3923c63c56dcad907a9b98433ef18c352c23faa79) | Resolver alone allocated 4.5 gross to provider and 1.5 gross to client; both resolved, zero held. |

Observed balance deltas: 8.4745 provider + 1.4955 client + 0.03 fee account = 10 XLM. Network transaction fees are separate. Do not hard-code the observed rate. The test fee recipient was a fixture, not a verified production address.

**Not proven by the first experiment:** normal release, token trustlines, USDC, hosted API, fee rounding for other inputs, signer recovery, or seven days of inactivity. No timer was exercised. Testnet history may reset; repeat with fresh accounts and retain redacted evidence for the selected deployment.

## Experiment 2 · Two protected team payouts

Stellar Testnet, disposable accounts, native test XLM, zero platform fee. Same escrow WASM as experiment 1. Separate fixed contracts for release and resolution; the combined role configuration failed initialization simulation with error 46 (resolver role overlap).

| Component | Contract | Deployment |
| --- | --- | --- |
| Escrow | CA5EZMDTKXIXDFK4D5YP4ZXKHRN2KVZKF5PSCAS353ZE4E4TGUUSYVRH | [Deploy](https://stellar.expert/explorer/testnet/tx/cce0c75f3f6f59e2224c7ea47df0f7354af9da19edcacd62cb92e05f9c8e69b1) |
| Release | CBRDGOCWIKFRKY6G7QRT2USMKXCFYVP7BV5QBANN3HB74AJJKOFPEDIK | [Deploy](https://stellar.expert/explorer/testnet/tx/0573878acb681251077af4714a0484c465148c92044e74dbfa419ed2559cd333) |
| Resolution | CDOUCR45XCHKTM2F32CFHTL4GFIBJMADXJSNKC3JZYDNJF7UAZZWZCWT | [Deploy](https://stellar.expert/explorer/testnet/tx/c92ad55a84884fadede3526f532bad7f20bc36dbf17a90453abe628a9d1f2885) |

[Fund 10](https://stellar.expert/explorer/testnet/tx/b5fd0bbaa50ec45fbaedd4dbbcbaa669805bf77f0f358e8f679fe1adc88aa5d2), deliver both, [approve first](https://stellar.expert/explorer/testnet/tx/b0b0214ba1e1c7880e712b8bdf17ad0ad56a758df743dc926e4286a8c62eb351), release first, [dispute second](https://stellar.expert/explorer/testnet/tx/b8108c0aed85c0349a530e26afe7012ab4db858d4f4211890a48423ccf01a000), resolve second. Confirmed balance changes exclude network fees.

| Ledger and action | Gross | Provider | Collaborator | Client return | Escrow fee | Still held |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 6323098 [Release 70/30](https://stellar.expert/explorer/testnet/tx/13afdb7058acac9e223b7f46e515603730695a18d44741ed64c12fadd430d1de) | 4 | 2.7916 | 1.1964 | 0 | 0.012 | 6 |
| 6323102 [Resolve 60/40](https://stellar.expert/explorer/testnet/tx/fed10d38de0c6c0dc742b8c63b82399ac66084198fad4fa77f715b9b0ad7ad2a) | 6 | 2.6919 | 1.7946 | 1.4955 | 0.018 | 0 |

The second allocation was 4.5 gross to the team and 1.5 gross to the client. Both routes ended at zero. The first milestone was released; the second was resolved, not released.

**Simulation only:** direct client release, claiming the route's authority without its invocation, a different caller without client authorization, an oversized second credit and replay of the first release failed. These probes do not establish exhaustive bypass resistance or rollback on a submitted failure. No USDC, variable allocations, real arbitration or production deployment was tested.

## Experiment 3 · Circle Testnet USDC qualification · 2026-12-20

Qualified the pinned Trustless Work V2 multi-release WASM directly against Circle Testnet USDC and Novo's two configurable route contracts (`novo-escrow-release`, `novo-escrow-resolution`), covering Checks 1–4, 6 and 7 from [research-mvp.md](research-mvp.md). Disposable keys were kept in Windows Credential Manager (`--secure-store`); no seeds or bearer tokens were stored in the repository.

### Pinned artifacts

- Network: `Test SDF Network ; September 2015` (protocol `30`).
- Asset: Circle Testnet USDC issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (7 decimals).
- Trustless Work V2 WASM SHA-256: `3d9241655390f03c80536a2ef29dc350fb6c50f4d29dec380c366ab7ec24263c`.
- `novo_escrow_release.wasm` (`8,591` B) SHA-256: `0e402fe5f8ef83cfe45174f00a75cd0d0dac50acea2f5b82aadcadb42789fd79`, uploaded in [228030d9...](https://stellar.expert/explorer/testnet/tx/228030d9f5cfe252cf82e46c0871edaded3c17e15a52677fa752ec9be3f3a014).
- `novo_escrow_resolution.wasm` (`10,179` B) SHA-256: `0b03e8dbdeca60a892e961222f19e9094e66121202d89a36a942152466e28c99`, uploaded in [e08222cc...](https://stellar.expert/explorer/testnet/tx/e08222cceacb71f146098e2a8c3b8500e09b2d5d2aa3d19746da1dc4c3482874).
- Fee sink trustline tx: [00083f47...](https://stellar.expert/explorer/testnet/tx/00083f47d6b7cd4d28ba98d5764abb92159a8c002eac5ca5625b1d4795b3700f).
- Role accounts: deployer/admin/platform (`GDULIFZ...`), client/approver (`GAWXSJV...`), provider/recipient 1 (`GALLRZR...`), collaborator/recipient 2 (`GCEYK3X...`), independent resolver (`GDMOUXY...`), isolated fee sink (`GAT2U52...`), initially untrusted recipient (`GAKXQSO...`).

### Escrow A · 4.00 USDC (1.60 [70/30] + 2.40 [60/40]) + 0.20 excess

| Component | Contract | Deploy tx (ledger) |
| --- | --- | --- |
| Escrow A | `CA4N6S3325DIVEO5WNWTHRJGEZHMDHGYJMQAYNMSUVP4SNQBCXLZ6MRW` | [dfdccd21...](https://stellar.expert/explorer/testnet/tx/dfdccd2139b2bd397a0301cd03cc1996c5e7224f9d0224d37f3be377bd5435ac) (`6353461`) |
| Release A | `CBLOMNZ3RMMYDB4JKZKZEWW2KSA3CVA23K47LRCCOG7YYXBHA5R4GYI3` | [a8c7999e...](https://stellar.expert/explorer/testnet/tx/a8c7999ec17d5ef8b77eff2a041a7a465424c1e44c9fafde55ecb0eb35f225f4) (`6353463`) |
| Resolution A | `CAGKUV4F5LMUMVKLKBZNIKM5TYCNNMB5KSM6J33BG3I744EC3BR33LGA` | [2847ad5b...](https://stellar.expert/explorer/testnet/tx/2847ad5bd354c8ba993e81c3617a2e4cfc9a92ad5ead2b315894078e1c968db1) (`6353464`) |

| Ledger | Action | Tx | Confirmed USDC delta |
| --- | --- | --- | --- |
| `6353469` | Initialize (`platform_fee: 0`, USDC SAC, disjoint routes) | [83087641...](https://stellar.expert/explorer/testnet/tx/8308764144c4aa652fd5cc354288e55d2535e260a5da1135273d136912a81448) | `0` |
| `6353517` | Partial deposit | [ac46ecdc...](https://stellar.expert/explorer/testnet/tx/ac46ecdc499513e45bb75ab5f2c1ecd2bec2c741596d87955604ce71daad48ca) | Client `-1.60`, Escrow A `+1.60` |
| `6353523` | Remaining deposit | [a02ea583...](https://stellar.expert/explorer/testnet/tx/a02ea583b66ab3e391d50c63ce52a4c85b8368bd16e186999513e7a780054c93) | Client `-2.40`, Escrow A `+2.40` (`4.00` held) |
| `6353526` | External excess transfer | [3cecd9f4...](https://stellar.expert/explorer/testnet/tx/3cecd9f4d1f40dd34ba997a04350bbb7fc3daaba2df7050772faf6bbac21472f) | Client `-0.20`, Escrow A `+0.20` (`4.20` held) |
| `6353530` | Deliver milestones 0 and 1 | [2d328a17...](https://stellar.expert/explorer/testnet/tx/2d328a17e62b76be4c01c0639b4993823affa575f3cb5537626093fe62a1d03d) | `0` |
| `6353533` | Approve milestone 0 | [cf370f17...](https://stellar.expert/explorer/testnet/tx/cf370f17694c45a6fadc14d69bf456e1845535bd6d98f687751e8ffae0ad5ee6) | `0` |
| `6353536` | Release milestone 0 (`70/30`, `0.3%` fee) | [36518f7a...](https://stellar.expert/explorer/testnet/tx/36518f7adbc6f05a688b1d3f925b32d2d57cd919c70eeebd21e9d5aeae4c3f8f) | Escrow A `-1.60`, Provider `+1.11664`, Collab `+0.47856`, Fee `+0.0048`, Release A `0` |
| `6353539` | Dispute milestone 1 (provider only, client offline) | [5c4b1636...](https://stellar.expert/explorer/testnet/tx/5c4b1636e6bf986717f7f194b59e6bf67cbae19ff25cad153655f6dfb2cda790) | `0` |
| `6353544` | Resolve milestone 1 (`0.60` client / `1.80` team gross, `60/40`) | [80ae9af4...](https://stellar.expert/explorer/testnet/tx/80ae9af4891c8653a8d596c973628576102f793702ce7f26be4cdef69270ca8f) | Escrow A `-2.40`, Client `+0.5982`, Provider `+1.07676`, Collab `+0.71784`, Fee `+0.0072`, Resolution A `0` |
| `6353549` | Withdraw excess (`0.20` gross) | [734b6392...](https://stellar.expert/explorer/testnet/tx/734b6392ff4cf44d7c70fc053fd77f5399853688863921dd6e241e170ae6e872) | Escrow A `-0.20`, Client `+0.1994`, Fee `+0.0006`, Resolution A `0` |

Escrow A ending balances: Escrow A `0`, Release A `0`, Resolution A `0`, isolated fee sink `0.0126 USDC` (`126,000` stroops = `48,000 + 72,000 + 6,000`). Network XLM fees are separate.

### Escrow B · 1.00 USDC (0.50 [70/30 w/ missing trustline] + 0.50 [60/40 full refund])

| Component | Contract | Deploy tx (ledger) |
| --- | --- | --- |
| Escrow B | `CAICF7VIL6LML5ZMIM43CWJFSFHCIKORW2HWXSNONB6SU3M7ETJENMUN` | [6b744a81...](https://stellar.expert/explorer/testnet/tx/6b744a81e0ea14a27c544d10df0cfbc99a7f625b688d05a5a79fdc429be97cd8) (`6353552`) |
| Release B | `CCJEYFNERJ4VE76L5KV7GIF7LJ6TJZD5IDIP47WAYQWANUD2PH5PHDLZ` | [48f8f62d...](https://stellar.expert/explorer/testnet/tx/48f8f62d91ddd438ae9a2d72e544818d1030a8b12f5516ad299fdb3217a2f84c) (`6353553`) |
| Resolution B | `CAYCD75BYARPDETOG6HU6SBAY76T26WCPD2DJX5DYH75FWDXGXFZHYK6` | [9a95ca97...](https://stellar.expert/explorer/testnet/tx/9a95ca974b23d9ebb64dcdb551bffadc1b96258364cbdb81ef711d679b3b2497) (`6353555`) |

| Ledger | Action | Tx | Confirmed USDC delta |
| --- | --- | --- | --- |
| `6353556` | Initialize (`platform_fee: 0`, USDC SAC, disjoint routes) | [b83144aa...](https://stellar.expert/explorer/testnet/tx/b83144aa75174fc0eed1706b4e731a1c50f362a17bf91d01bc28478c3aa710ab) | `0` |
| `6353558` | Fund full deposit | [23083e36...](https://stellar.expert/explorer/testnet/tx/23083e36ba4c21c29770bcdf1170c1081c7523ddd8d4b5b63851781e2b30e815) | Client `-1.00`, Escrow B `+1.00` |
| `6353559` | Deliver milestones 0 and 1 | [84fa439b...](https://stellar.expert/explorer/testnet/tx/84fa439b33aa802700d472ca1c5fe6e6612116d5c690dbe488b2f215f3a8760d) | `0` |
| `6353561` | Approve milestone 0 | [bb1ac0e3...](https://stellar.expert/explorer/testnet/tx/bb1ac0e39d10f0d1f86756cb4f0ce3287998a0bf3a5004e3525e3e155f7e3ac4) | `0` |
| — | Attempt release milestone 0 without `notrust` USDC trustline | Rejected (`Error(Contract, #13)`) | `0` deltas; `released = false`, `1.00` remained held |
| `6353565` | Add USDC trustline to `notrust` | [34fd2851...](https://stellar.expert/explorer/testnet/tx/34fd28516992bf0e34a52c25697c09580cd4b54f9feb838fe5ef3f1243036952) | `0` |
| `6353568` | Retry release milestone 0 (`70/30`, `0.3%` fee) | [32862748...](https://stellar.expert/explorer/testnet/tx/32862748cd31080dc56d3e4dbf1d1d1fc14c7212dad352dd037b19f9957655ed) | Escrow B `-0.50`, Provider `+0.34895`, Notrust `+0.14955`, Fee `+0.0015`, Release B `0` |
| `6353574` | Approve milestone 1 (unreleased) | [08a69c49...](https://stellar.expert/explorer/testnet/tx/08a69c493b1fafe558fc79cf48da19f66e7dcff891beadc903add4959e7b97db) | `0` |
| `6353578` | Dispute milestone 1 after approval (provider only, client offline) | [25d97e8f...](https://stellar.expert/explorer/testnet/tx/25d97e8fb32e52b98014c3eee39ccf79aee71f797c235ef574d8f13b72c36ce5) | `0` |
| `6353582` | Resolve milestone 1 (full refund `0.50` client / `0` team) | [79106b57...](https://stellar.expert/explorer/testnet/tx/79106b57a25222d1e583a6fce8c96d82f2acffff64c835b672e6b0da146078a0) | Escrow B `-0.50`, Client `+0.4985`, Fee `+0.0015`, zero team transfers, Resolution B `0` |

Escrow B ending balances: Escrow B `0`, Release B `0`, Resolution B `0`, cumulative isolated fee sink `0.0156 USDC` (`156,000` stroops = `126,000 + 15,000 + 15,000`).

### Negative, bypass and post-funding mutability probes

| Probe | Result |
| --- | --- |
| `manage_milestones` by `admin` after funding | Rejected `Error(Contract, #47)` (`MilestoneUpdateNotAllowedWithFunds`) |
| `update_escrow` mutating `roles.dispute_resolvers`, `roles.release_signers`, `roles.approvers`, `platform_fee`, `trustline.address`, or `title` | Rejected `Error(Contract, #9)` (`EscrowPropertiesMismatch`) |
| `update_escrow` with unchanged top-level fields and altered `milestones[0].receiver` | Returned `0` (`ChgEsc`) while silently preserving the original `receiver` (`CBLOMNZ3...`) unchanged |
| `withdraw_excess` while milestones are open | Rejected `Error(Contract, #5)` |
| `ReleaseRouteA.release` before approval | Rejected `Error(Contract, #7)` (`EscrowNotCompleted`) |
| Direct `EscrowA.release_funds` bypassing route | Rejected `Error(Contract, #2)` (`OnlyReleaseSignerCanReleaseEarnings`) |
| `EscrowA.approve_and_release_milestones` bypass | Rejected `Error(Contract, #50)` (`SignerMustBeApproverAndReleaseSigner`) |
| Duplicate `ReleaseRouteA.release(0)` | Rejected `Error(Contract, #3)` (`Closed`) |
| `ReleaseRouteA.release(1)` during dispute | Rejected `Error(Contract, #3)` (`EscrowOpenedForDisputeResolution`) |
| Direct `EscrowA.resolve_dispute` bypassing route | Rejected `Error(Contract, #25)` (`OnlyDisputeResolverCanExecuteThisFunction`) |
| `ResolutionRouteA.resolve(1)` with off-by-1 `expected_team_net` | Rejected `Error(Contract, #5)` (`AmountMismatch`) |
| Duplicate `ResolutionRouteA.resolve(1)` | Rejected `Error(Contract, #3)` (`Closed`) |
| `ReleaseRouteB.release(0)` with missing recipient USDC trustline | Rejected `Error(Contract, #13)` (`trustline entry is missing`); zero balance change, retry succeeded |

**Qualification notes:** `stellar --send=no` simulates auth permissively, so `ReleaseRouteA.release` invoked as `creator` during simulation passed host auth and failed at `Error(Contract, #7)` (`EscrowNotCompleted`); `require_auth` enforcement for both routes is covered directly by `novo-escrow-release` and `novo-escrow-resolution` unit tests (`MockAuth`).

**Open gate (Check 5):** protected checkout remains **disabled** until an independent human/operational resolver, arbitration policy, response SLA, and lock-risk exit decision are formally accepted. No production or mainnet deployment is authorized by this Testnet qualification.

## Experiment 4 · 2-of-3 multisig resolver exit path (Check 5) · 2026-12-20

Verified native Soroban classic multisig enforcement on `novo-escrow-resolution` under [ADR-0017](adr/0017-pilot-resolver-governance.md) with zero contract changes, using Circle Testnet USDC and disposable keys stored in Windows Credential Manager (`--secure-store`).

### Multisig resolver and contracts

- Resolver account: `GAR2WCLTGGC7LXHGUISQ3LVGW4X34LVNJXC75PYMXULQ2EKCSL5HUUHZ` (`low/med/high` thresholds `2/2/2`).
  - Signer 1 (master): `GAR2WCLT...` (weight `1`, intentionally kept offline during recovery).
  - Signer 2 (operator co-signer): `GD4I5DDOIVXXS7GKPLEMRBKXBZ6R5JO5GG6FBJVDGIHYHGEUWJUXGGLS` (weight `1`), added in [1134c11c...](https://stellar.expert/explorer/testnet/tx/1134c11ca197307c6040bd113f4f39fd7486abd87bedb40fc9e5a67531df4901) (ledger `6353978`).
  - Signer 3 (cold backup): `GCD5IPTRWMZEURPQSCMDAMBU6X7NZRXPERAFKA7YU6OTL4DOTF5XVVM6` (weight `1`) + thresholds `2/2/2`, set in [4d45ac67...](https://stellar.expert/explorer/testnet/tx/4d45ac67476411d92106a584e952166b0939cc9294044cf3a796531f2d966aab) (ledger `6353982`).
- Escrow C: `CCRJMHDDKV2WRVV5DNTAO5EMHTFWBCRQF2665WDTM4S2INLS4S7W2VVP` ([7b5f296f...](https://stellar.expert/explorer/testnet/tx/7b5f296f6aa3fe8ae82db85f6e7e981fc1e3c74f03cea645b30e03a92e8816c3), ledger `6353985`).
- Release C: `CD7GYDYFJUHNVGKFETIPKD52HZAHBSANCU64Z75X5UKBPWJOQN4WTYTH` ([c4ab58d1...](https://stellar.expert/explorer/testnet/tx/c4ab58d16360329abf43718926ebe3c7a0c382d7ba9b8c3a13ec283f3c1eb62e), ledger `6353993`).
- Resolution C: `CAPUPWCRY6H4F3UGXUCYX2FRGEXM5LZPPUFN437TXU3VCXSJJ6TTWRHY` ([1363009b...](https://stellar.expert/explorer/testnet/tx/1363009b8858b1ed9f49a2ccd37eb8fc036b4fd970c705aa4074f75c561de3bd), ledger `6353995`).

### Observations

| Ledger | Action | Tx / result | Confirmed USDC delta |
| --- | --- | --- | --- |
| `6353997` | Initialize (`0.20 USDC`: `0.10` [70/30] + `0.10` [60/40]) | [ba830ccb...](https://stellar.expert/explorer/testnet/tx/ba830ccb6772c0d95ce25229fc4e91208581f89082dc6060c49e0c90b08e9db8) | `0` |
| `6354000` | Fund full deposit | [10d88904...](https://stellar.expert/explorer/testnet/tx/10d88904637aa503c5b57d13c365a40b820d82aafc4a286d099f6f0ea5fff460) | Client `-0.20`, Escrow C `+0.20` |
| `6354004` | Deliver milestone 0 | [f7330f8f...](https://stellar.expert/explorer/testnet/tx/f7330f8f00fc4f1653e5312db1022d943ad81f0eb01921ec6a5caf65c304a927) | `0` |
| `6354005` | Dispute milestone 0 (provider only, client offline) | [8e722957...](https://stellar.expert/explorer/testnet/tx/8e7229579e559d794ccaaa5790c24c16bf9c9b7ee0f1fd7d958bb00fb07c1025) | `0` |
| — | Submit simulated `resolve(0, 0.04, 0.06, 0.05982)` signed by `cosigner2` only (`1-of-3`) | Rejected `TxBadAuth` (`84605469...`) | `0` deltas; `resolved = false` |
| `6354022` | Append `backup3` (`2-of-3`, master offline) and submit same tx | [84605469...](https://stellar.expert/explorer/testnet/tx/8460546962b7e39f1e87f4c1483a52763b728bf5c43a59e70e346ddcc08edce8) | Escrow C `-0.10`, Client `+0.03988`, Provider `+0.041874`, Collab `+0.017946`, Fee `+0.0003`, Resolution C `0` |

Escrow C retains `0.10 USDC` for untouched milestone 1; cumulative isolated fee sink is `0.0159 USDC` (`159,000` stroops). Both the negative (`1-of-3` `TxBadAuth`) and recovery (`2-of-3` without master key) paths passed using the exact same assembled Soroban transaction hash. Protected checkout remains disabled until Increment 5 delivers the UI, evidence handling and pre-funding lock-risk disclosure.
