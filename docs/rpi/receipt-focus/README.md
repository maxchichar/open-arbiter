# After confirming a purchase, the visitor is on the receipt

Tier: critical (it touches the page's code around a purchase; it changes nothing about the purchase itself). Request: owner, 29 Dec 2026, after the [automated check](../design-overhaul/screen-reader-check/README.md) found the point: "move focus to the receipt (a focusable heading or region with a name) after confirming, red test first; ship it together with #81".

## Research

- Pressing "Accept" opens the box; "Accept and settle" closes it and the browser puts the focus back on "Accept". When the deal is made, the list of offers is drawn without that button, so the focus falls to the page's body. A keyboard or screen-reader visitor is then nowhere, and starts again from the top.
- The page drew all receipts anew at every change of its state (a bid from the chat, a second deal). A focus on a receipt would have been lost at the next one.
- Firefox scrolls a focused element only until its top edge is in view: on a phone, 54 px of the receipt stayed below the screen.

## What changes (`sites/oja/js/app.js` only)

- **Each receipt can take the focus and has a name:** "Receipt from Zuvaleko Grains. Signature verified". It is an `article` with an `aria-label`. It isn't an extra Tab stop, because nothing in it can be operated; the next Tab goes on from there.
- **After "Accept and settle" the focus goes to that receipt,** and all of it is scrolled into view.
- **Not if the visitor went on:** someone who is already in another field stays there.
- **A receipt on the page stays the same element** and is drawn again only if it changed, so it keeps the focus.
- **In the chat nothing changes:** after a purchase there the visitor stays in the conversation.

The look, the words on the page, the announcement ("Deal: … The receipt is below."), the box and the purchase are the same.

| Other ways | Why not |
| --- | --- |
| A Tab stop on every receipt (`tabindex="0"`) | One more stop for everyone, on something that can't be operated, and the focus would still be lost after confirming |
| Focus on the message under the form | It is above the receipt, and doesn't lead to it |

## Checks

| Check | Result |
| --- | --- |
| [`red.txt`](red.txt) | before the change, in Chromium, Firefox and WebKit: "after confirming, the focus is on BODY" |
| [`red-at-once.txt`](red-at-once.txt) | the first version of this fix, with the test below: the focus was taken from the visitor, in all three browsers |
| [`green.txt`](green.txt) | all 22 cases of `design_check.py` in each browser, and the slow-network check |
| [`controls.txt`](controls.txt) | the page broken in 40 ways, 7 of them about this; each noticed in each browser |

The two new cases: a purchase by keyboard on a wide screen and by pointer on a phone (name, visible focus, whole receipt in view, still there after a refresh, the next Tab goes on); and a visitor who went back to the form while the arbiter was slow. The case of a failed message in the chat now also checks that the visitor stays in the chat.

The check for K8 and L8 was rehearsed on a local copy in Chromium and Firefox: every line ok, the focus on the receipt and still there after 20 s, the deal announced once.

**A fault in the first version, found by CI.** It noted where the visitor was only when the browser reported the box as closed. Someone who was in a field by then counted as still on the button, and lost the focus to the receipt. On this machine all three browsers happened to pass; on GitHub's, Chromium failed twice. The page now remembers the button that was pressed, and the test goes to the field before that report, so it meets the case every time.

**Not shown:** what a real screen reader says, and in which order: the name of the receipt may cut into the announcement of the deal.

**Undo:** revert the commit; nothing else depends on it.

## Shipping

With #81, in [one list for staging and production](commands.md).
