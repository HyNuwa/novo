---
name: novo-design
description: "Trigger: designing, implementing or reviewing any Novo screen, component, token, color, type, spacing, icon, motion, focus or state. Apply Receipt Grid before delivery."
license: UNLICENSED
metadata:
  author: Novo
  version: "1.0"
---

# Receipt Grid

## Activation Contract
Use for every Novo visual change. Read the [rules](references/system.md) and inspect the [specimen](../../../apps/web/design/index.html) first.

## Hard Rules
- Use [semantic roles](../../../apps/web/design/novo.css) inside a `.novo` root. Never introduce a page-specific palette.
- Use heavy sans for facts, italic serif for one editorial phrase, mono for metadata. Keep financial figures upright and tabular.
- Preserve one clear next action. Show the amount, asset, network and effect before a signature. Never trade payment semantics for visual fidelity.

## Decision Gates
- Marketing: paper, dotted field, stepped buttons. Use an illustrated receipt, not a generic crypto dashboard.
- Workspace: solid surfaces, thin rules and functional controls. Keep private team details here.
- Escrow: night panel, milestone, responsible actor and status. Approval and release are separate.
- Public checkout: ice canvas, white receipt, merchant and total first. No internal names.

## Execution Steps
1. Select the surface and component states. Reuse existing tokens before extending them.
2. Test 320, 390 and 1440 px, keyboard, zoom, motion preferences and long values. Use [audit settings](kero-audit.json).
3. Check permissions and fee precision against product specs. Update these rules alongside visual changes.

## Output Contract
Report the components and surfaces used, checks observed and any unverified device or accessibility behavior.

## References
- [Product journeys](../../../docs/experience.md)
- [Public data boundaries](../../../docs/adr/0014-split-visibility.md)
- [Milestone review](../../../docs/adr/0013-milestone-review.md)
