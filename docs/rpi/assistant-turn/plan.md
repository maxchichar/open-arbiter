# The assistant's turn: well inside 90 seconds, and honest when it fails

Tier: **critical** for the tool descriptions, the market state and the rules on binding calls; **standard** for the page's texts. Owner's approval, 28 Dec 2026: option 2, `gemini-3.5-flash-lite` as the default for Google keys set from our own page, a short settings note, the corrected "nothing ran" rule, and the page notice after a failed message. Red tests first, nothing deployed, the runtime unchanged.

## Research (27 Dec, local, scripted model, no key)

- The runtime gives each message **90 seconds over all its model calls**, which run one after another (`runtime/engine.js` line 611, `DeadlineClock` in `runner.js`). Only an open dialog stops the clock. It never repeats a call that was answered 429 or 503.
- A model that follows our instructions makes **6 calls for a bid and 6 for a purchase**: both agents read the market. That is 15 seconds a call. The owner's real-model try on staging failed on the 90 seconds, then on a 503.
- `gemini-3.8-flash`, the runtime's default for Google keys, thinks at "medium" and takes about 11.6 s to a first answer; `gemini-3.5-flash-lite` thinks at "minimal" and takes about 4.7 s (artificialanalysis.ai, 27 Dec).
- **Our rule is wrong for the dealer.** A model call of the dealer that fails *after* the bid reaches the steward as "Error from tool 'oja_dealer'", which our text explains as "nothing ran". The steward asks again, a second dialog opens, and the arbiter refuses with `identical_terms`. No second deal is possible.
- After a failure the chat says only that the message failed, though the page may already show the new offers or a receipt.

## What changes

| | Change | Where |
| --- | --- | --- |
| 1 | Only the dealer reads the market for a bid or a purchase. The steward names the item, or the offer by seller, item, quantity and total | `oja_market.hocon` |
| 2 | The chat widgets (CRUSE) are off; shorter rules and tool descriptions; a shorter `how_prices_work` in the market state | `oja_market.hocon`, `site-actions.js`, `js/market.js` |
| 3 | An error from `oja_dealer` means "it may have happened": read the market, report what is there, don't ask again | `oja_market.hocon` |
| 4 | Google keys get `models/gemini-3.5-flash-lite`; a note in the settings recommends a fast model | `js/provider-guard.js`, `site.js` |
| 5 | After a failed message the page says what went through, or that the offers and receipts shown still stand | `js/turn-notice.js`, `site.js`, `index.html`, `design/pages/oja.css` |
| 6 | The real-model script reports calls and seconds after a failure too, and takes the 90 s as what it is: per message | `tests/real_model_check.py` |

**Unchanged:** the two agents and who holds the binding tools (S1-1), both confirmation dialogs (invariant 5), the input schemas, the bridge, the policy, `runtime/`, the arbiter.

## Acceptance

1. A bid and a purchase take 5 model calls each in the scripted flow, only the dealer reads the market in them, and each sends less than half of what it did.
2. Neither agent is offered `render_cruse`; neither text names it.
3. If the dealer fails after the bid, the steward's rules send it to the market, and the visitor is asked once.
4. A Google key fills in the fast model; the other providers' defaults don't change; nothing is sent before "Save and start".
5. After a failed message the notice says exactly what the page holds, in one live announcement, and goes away with the next message. It claims nothing when nothing is there.
6. All suites, the three browsers, 0 policy violations, the size budget.

## Trade-offs

- **No forms or choice cards in the chat** (the owner judges from the before and after screenshots).
- The build prints one warning: `No "cruse" block`.
- A saved setup keeps its model: the new default reaches only a key entered from now on.
- The dealer picks an offer by its seller, item, quantity and total instead of an id. The confirmation dialog still shows the seller and price of the offer it picked, from the page's own data.
