# User journeys and design direction

**Design rule:** show the amount, who controls the next step and what the next signature does. The checkout is a payment document, not a wallet dashboard.

## Entry points

For a workspace, show **Connect wallet** and then **Sign in**. Explain that the challenge proves control without moving funds. If the user declines, keep private data closed. A wallet or network change ends the session.

For a direct payment, skip sign-in entirely. A protected invitation instead requires sign-in with the designated account. Do not advertise sign-in methods that are not available in the pilot.

## Create a payment

Choose **Direct payment** to collect now or **Protected payment** to hold funds for review. Show the required fields first, with optional settings below. Changing modes keeps conflicting terms visible for correction instead of silently removing them.

For a direct payment, preview each price window side by side with its recipient amounts. For a protected payment, preview the upfront deposit, milestones, fees and who acts next. Use the [rule matrix](../openspec/specs/payment-rules/spec.md) to explain why an option is unavailable.

## Direct · a studio quotes 500

1. The creator signs in, selects a saved 70/30 team and chooses an expiry and early price of 450. Preview shows both sets of shares and the exact cutoff with timezone.
2. Before publication, the creator sees what anyone with the link can inspect. The client sees the merchant, amount and terms first. **View payment distribution** expands to show exact addresses and amounts without internal team labels. See [visibility policy](adr/0014-split-visibility.md).
3. Checkout shows **Pay 450** and the asset. If the price becomes 500, stop and present the new price. Never carry the earlier signature forward.
4. While confirming, show the attempt reference and a status check instead of another pay button. On success show net credits and a verifiable receipt. On cancellation or expiry explain why payment is unavailable.

## Protected · a studio delivers design and implementation

1. A private invitation opens a sign-in prompt. The designated client reviews the two milestones, evidence checklist, revision allowance, deadlines, resolver, fees and asset.
2. **Fund escrow** shows the opening deposit. After confirmation show **Held**, not income. Unexpected deposits route to reconciliation.
3. The creator submits a version. Review shows remaining rounds and an absolute deadline alongside any countdown. A correction request needs a reason and unmet criteria.
4. **Approve delivery** and **Release funds** are distinct actions. An overdue review offers arbitration, not an automatic payout. A dispute suspends normal actions while its outcome is verified.
5. The resolver reviews scoped history and previews gross allocations, net credits and fees. The final view separates released, returned, held and charged amounts.

For team projects, the creator can reuse a team or choose different shares for each milestone. Both parties review the frozen distribution before funding. The client sees addresses and estimated amounts, not private labels. On release, show the actual net credits. On a partial refund, show the client return separately from the remaining team split.

## Interface baseline · proposed

- Use a restrained neutral surface, one primary action per step, tabular numerals and a persistent Testnet label. Preserve full precision on demand and never hide a nonzero fee through rounding.
- Use text and icons as well as color: pending, held, action required, disputed, confirmed and unavailable. Put the responsible actor beside the status.
- On mobile, stack the terms above the action. Support keyboard navigation, visible focus, error summaries and screen reader announcements for status changes without announcing every countdown tick.
- Verify a forwarded private invitation, rejection in the wallet, stale data and resumed checkout in the prototype. Select typography, color tokens and component library only after reviewing those screens.
