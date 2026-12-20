# Novo / Receipt Grid

A studio sends a quote, a client reviews it on a phone, and collaborators check what they earned. Treat these screens as financial documents. The five supplied artboards establish the visual direction. Their amounts, dates, names and buttons are examples, not product rules.

## 01 · The visual signature

Use a black typographic spine, one italic turn of phrase and a few deliberately stepped pixels. The ticket, not the coin, is the core object. Reuse its horizontal rules, registration marks, barcode and offset paper edge. Keep barcodes decorative, never evidence of payment.

| Reference | Keep | Adapt in product |
| --- | --- | --- |
| 05 · Hero | Warm dot paper, italic second line, black stepped actions, pixel arrow | One primary action. No texture behind a form. |
| 01 · Direct | White ruled grid, numbered rows, two-color allocation | Put full values outside small segments. Name the current price window. |
| 02 · Protected | Near-black grid, dark inset panel, lime accent | Show held vs released. Replace combined approval/release with two explicit steps. |
| 03 · Checkout | Ice surface, offset white document, corner pixels | Stack on phones. Show business identity, never internal recipient labels. |
| 04 · Closing | Full lime field, wide black type and ticket | Marketing only. The closing banner must not resemble a success notice. |

## 02 · Color

[CSS source](../../../../apps/web/design/novo.css) owns values. Use `--bg`, `--panel`, `--text`, `--muted`, `--line`, `--divider`, `--action`, `--on-action` and `--ring` for components. Apply a `data-surface` wrapper inside the root: white, night, ice or signal. Paper is the default. Do not infer an agreement's state from its theme.

- Lime is action on night, a highlighted share on paper, and a marketing field. Always use ink on lime. Sky identifies the second share. Do not reuse these colors alone to indicate success or error.
- Coral, pink, cobalt and mint are decorative inks. Use at most two in one illustration besides the multicolor mark.
- Use text with status dots. Target 4.5:1 for ordinary text, 3:1 for large text and functional boundaries. Dividers are not input outlines.

## 03 · Type and figures

| Role | CSS | Use |
| --- | --- | --- |
| Display | `.nv-display`, 44–96 px | One short statement in bold grotesk. |
| Emphasis | `.nv-italic`, 1.05em | Editorial second line, never a monetary value or button. |
| Section / title | `.nv-heading`, 32–60 px / `.nv-title`, 24–32 px | Name the task, not the implementation. |
| Amount | `.nv-money`, 28–48 px | Align comparison columns right. Keep currency visible. |
| Body / metadata | 16/24 px / `.nv-label` 14 px mono | Use brackets for section labels, not every caption. Limit prose to 68ch. |

Use the system sans, Times-style italic and monospace fallbacks defined in CSS. Do not download fonts at runtime. Preserve asset precision on demand. Never round a nonzero fee to zero. Keep time zone and exact timestamp beside a countdown.

## 04 · Geometry and marks

- 4 px base. Use 8–12 px within controls, 16–24 px for related items, 32–48 px between groups, 64–80 px for editorial sections. Desktop content max 1440 px, fluid gutters 16–64 px.
- Use a 1 px ink line for document divisions. Registration crosses sit on the frame, never on text. The landing dot pitch is 22 px; night grid pitch is 72 px.
- Use square editorial frames, 6 px controls and 16 px escrow panels. Nested radii cannot exceed outer radius minus inset. Pills indicate status or secondary editorial navigation. Shadows are flat offset paper, never soft floating panels.
- The [wordmark](../../../../apps/web/design/novo.svg) is a reconstructed vector. Give it one letter-height of clearance; retain its proportions. Use a white lettering variant on dark surfaces. Do not recolor wallet providers' marks.
- Functional icons use a single stroke family with 16, 20 or 24 px sizes. Pixel crosses are decorative. Keep halftone drawings separate from actions.

## 05 · Navigation and behavior

Use one primary action per decision. Keep the logo and primary action when navigation collapses. Stack terms above actions on small screens. At narrow widths, move long shares into a list rather than shrinking figures. No horizontal page scroll at 320 px. Never lock zoom.

| Pattern | Implementation rule |
| --- | --- |
| Action | `.nv-button`; default rectangular for transactions, `data-shape="pixel"` for marketing, `data-kind="outline"` for secondary. Use an anchor for navigation. |
| Entry | `.nv-field` with a visible label, asset and linked inline error. `.nv-switch` wraps a native checkbox; show the financial effect before publishing. |
| Split | `.nv-split` illustrates two proportions. Keep a labeled list with exact values. For larger teams use ordered rows and a total, not an expanding rainbow. |
| Status | `.nv-status`: success, pending, error, held or neutral. Pair with the next actor. Approval alone never turns funds into income. |
| Checkout | Receipt with merchant, current price, deadlines, fees and expandable destinations. Reveal full addresses before signing. Guest checkout requires no account login. |
| Identity | Connect wallet → Sign in. Explain that the signature proves wallet control and moves no funds. Keep Testnet visible. Hide private content on disconnect or mismatch. |
| Escrow | Show deposited, held, released, returned and charged amounts separately. Milestone rows include title, amount and status. Overdue review offers arbitration, never an automatic payout. |

Use 48 px controls and at least 44 px touch targets. Preserve native focus order and a visible 3 px focus outline with 4 px offset. Use a 140 ms ease-out for switches and hover; disable motion under reduced motion. No animated balance counters.

## 06 · States and writing

Write in English, sentence case. Use a verb and an object: “Review delivery”, “Release 800 USDC”. Announce status changes politely, not countdown ticks. Label samples as examples.

| Situation | Show | Never |
| --- | --- | --- |
| Loading / reconnecting | Reserved amount space and “Checking payment…” | Substitute a zero or prompt a duplicate payment. |
| Empty / sparse | One useful next action; one recipient gets a 100% row | Invent graph history or placeholder earnings. |
| Dense | Group by time and align amounts; allow details on demand | Cut off the asset or hide a nonzero charge. |
| Wallet rejected | “Signature cancelled. No payment was submitted.” when known | Imply a transfer succeeded. |
| Pending / uncertain | “Waiting for confirmation” and a status check | Offer another payment while the outcome is unknown. |
| Expired / cancelled / changed | Block payment, explain why or request a fresh review | Charge a changed price without consent. |
| Disputed / held | State the next actor and what remains locked | Show held principal as available income. |

## 07 · Review

Reject generic gradients, neon glows, decorative chrome in financial forms, repeated nested cards and pixel fonts for amounts. None belongs to the reference hierarchy. Do not mistake a pixel ornament for an interactive icon.

Exact source fonts, brand artwork and sampled colors were not provided as original assets. CSS matches are visual approximations, not licensed font or logo originals. The specimen uses illustrative data, not payment logic.

Before shipping, inspect the narrowest viewport, focus order, long identifiers, 200% zoom, both price windows and the distinction between approval and release. Check that a forwarded link exposes no unintended team details and the user can explain what the next signature does.
