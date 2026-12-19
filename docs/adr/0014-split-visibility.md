# 0014 · Show payment destinations without publishing team records

Accepted · 2026-12-18 · [Checkout](../../openspec/specs/checkout/spec.md) · [Privacy](../../openspec/specs/security-privacy/spec.md)

Direct checkout leads with the merchant and total. Anyone with the direct link can inspect the exact destination addresses and amounts before signing. Novo keeps the association between those addresses and internal team records out of the public response.

## Who sees what in Novo

| Information or action | Direct checkout | Team administrator | Collaborator workspace |
| --- | --- | --- | --- |
| Total and payment conditions | Visible | Visible | Visible |
| Destination addresses and amounts | Expandable | All | Own only |
| Names, roles and internal agreements | None | Team records | Own only |
| Change a draft allocation | No | Yes | No |
| Change published terms | No | No | No |

For the MVP the administrator is the creator who owns the team. A collaborator proves control of an address in the published split. Each view has its own permissions: an administrator sharing a public link does not share their workspace privileges. Private escrow invitations retain their separate access rules.

## Trade-off

Hiding all destinations would prevent the payer from checking the proposed transfer. Publishing a named breakdown would disclose compensation unnecessarily. The chosen approach protects internal metadata, not transaction confidentiality: anyone with the link can infer proportions, and [standard Stellar transfers are public](https://stellar.org/blog/developers/developer-preview-confidential-tokens-on-stellar). A collaborator who obtains the public link can inspect the same breakdown as any visitor.
