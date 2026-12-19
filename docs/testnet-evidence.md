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
