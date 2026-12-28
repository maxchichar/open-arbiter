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
| 4b | The same default for Google keys on the storefront, whose question to Oja runs both sites' agents within the same 90 seconds (owner, 28 Dec, after the review of #78). No note there | `sites/tundolari/site.js` |
| 6 | The real-model script reports calls and seconds after a failure too, and takes the 90 s as what it is: per message | `tests/real_model_check.py` |

**Unchanged:** the two agents and who holds the binding tools (S1-1), both confirmation dialogs (invariant 5), the input schemas, the bridge, the policy, `runtime/`, the arbiter.

## Acceptance

1. A bid and a purchase take 5 model calls each in the scripted flow, only the dealer reads the market in them, and each sends less than half of what it did.
2. Neither agent is offered `render_cruse`; neither text names it.
3. If the dealer fails after the bid, the steward's rules send it to the market, and the visitor is asked once.
4. A Google key fills in the fast model, on Oja and on the storefront; the other providers' defaults don't change; nothing is sent before "Save and start".
5. After a failed message the notice says exactly what the page holds, in one live announcement, and goes away with the next message. It claims nothing when nothing is there.
6. All suites, the three browsers, 0 policy violations, the size budget.

## Trade-offs

- **No forms or choice cards in the chat** (the owner judges from the before and after screenshots).
- The build prints one warning: `No "cruse" block`.
- A saved setup keeps its model: the new default reaches only a key entered from now on.
- The dealer picks an offer by its seller, item, quantity and total instead of an id. The confirmation dialog still shows the seller and price of the offer it picked, from the page's own data.

## Results (28 Dec, local, scripted model)

| | Before | Now |
| --- | --- | --- |
| Model calls for a bid, and for a purchase | 6 and 6 | 5 and 5 |
| Characters sent for a bid | 74,683 | 35,919 |
| Characters sent for a purchase | 78,248 | 36,659 |
| Before anything is said, per call: front agent, dealer | 9,360 and 8,450 | 5,719 and 4,967 |
| Time each call may take on average | 15 s | 18 s |

At about 4.7 s a call (`gemini-3.5-flash-lite`, a published figure, not measured here) five calls take about 25 s. **Not shown here: a real model.** That is the owner's run after the staging list.

**Found on the way and fixed:**

- On a phone the four-column offers table was cut off by about 40 px, so the delivery time was out of view. The table is now all the chat has to compare offers with. It gets the bubble's whole width on a phone, and a check in three browsers holds it.
- A failed message isn't kept in the chat's history (the runtime saves it only after success). So after a failure the assistant doesn't know what was asked, and the rule "if they are not in this chat, read the market for them" is needed: that purchase takes six calls.

**Checks** ([evidence](evidence/)): `red-*.txt` show each new check failing before the change. `page.txt`: 19 cases in Chromium, Firefox and WebKit, the slow-network load (85.9 of 95 KB). `page-controls.txt`: each protection broken on purpose and noticed. `browser.txt`: the ten calls of a bid and a purchase, 0 policy violations. `tundolari.txt`, `crosssite.txt`, `interop.txt`: the storefront still gets its answer from the changed network. Unit tests: in CI. The storefront's default: `red-tundolari-*.txt` before the change, `tundolari.txt` and `tundolari-controls.txt` after it. In a first full run WebKit failed one case that this change does not touch (axe could not decide a contrast in "card in dark", `tundolari-try1-webkit-failed.txt`); the case then passed three times alone and in the full run.

## The chat before and after

The same conversation on both, with a scripted model. "Today" shows what a model *may* do with today's instructions: whether it draws a form or cards is its own choice each time.

| | |
| --- | --- |
| Asking for the terms | ![A form today; a question with three points now](screens/1-terms.png) |
| The offers | ![Three cards to click today; a table now](screens/2-offers.png) |
| Bought | ![The same receipt line in both](screens/3-bought.png) |
| The offers on a phone | ![Cards today; a table with four columns now](screens/phone-2-offers.png) |
| The reply fails after the bid | ![Only the error today; now also a box saying that the bid went through](screens/4-failed.png) |
| Settings with a Google key | ![gemini-3.8-flash today; gemini-3.5-flash-lite and a note now](screens/5-settings.png) |

**What is lost:** the visitor types the terms and the choice instead of filling in fields and clicking a card. **What remains:** the page's own form ("Haggle") with the same fields, and an Accept button on every offer on the page.

**To bring the widgets back:** the `cruse` block and its rules in `oja_market.hocon`. That adds about 3,600 characters to each front-agent call.
