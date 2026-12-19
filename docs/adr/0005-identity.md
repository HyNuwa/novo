# 0005 · Adopt progressive authentication without taking custody

Accepted · 2026-12-18 · [Authentication](../../openspec/specs/authentication/spec.md) · [Checkout](../../openspec/specs/checkout/spec.md)

Start with classic Stellar wallets. Keep the Novo account identifier independent of the wallet address. Connecting identifies a candidate account; verifying a [SEP-10 challenge](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0010.md) opens a private session; neither authorizes a movement of funds.

| Journey | Required proof |
| --- | --- |
| Direct checkout | Read terms without connecting. Connect and authorize the exact payment without registering or signing a login challenge. |
| Private workspace | Verify wallet control before returning private data. Resolve the same account on repeat visits. |
| Protected agreement | Verify control and check the designated role for each action. A forwarded invitation grants no rights. |

## Later sign-in methods

Google, email, passkey-based smart accounts and fee sponsorship are outside the MVP. Future credentials may identify a Novo account but must not silently link wallets, replace funded roles or grant signing authority. Require a separate linking and recovery decision before enabling them.

## Trade-off

Guest checkout follows [Request Finance](https://help.request.finance/en/articles/9909205-what-does-my-client-see-when-they-receive-an-invoice-from-me). Unlike [AllScale's progressive enrollment](https://docs.allscale.io/allscale-wallet/get-on-board-with-allscale-wallet/registration.md), the pilot requires an existing compatible wallet for private access. This avoids managing keys but excludes users without a wallet. Novo cannot restore lost wallet keys.
