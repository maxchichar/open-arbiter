# The pages tell the visitor what is true, and the buttons stay in view

Tier: critical (`sites/oja/site.js` builds the confirmation box). Found in the red-team pass of 1 Jan 2027.

| What was wrong | What changes |
| --- | --- |
| The bid's box said "ofada rice", the cheapest seller's goods, though the bid covers three kinds under `rice-50kg`. The best offer was often long-grain. | It names every kind that the bid covers. |
| On a phone, both buttons of the bid's box were below its visible part, in all three browsers; on a short screen the purchase's box had the same fault. | The details scroll and the two buttons stay at the bottom of the box. |
| If a purchase's answer was lost and the arbiter stayed away for a moment, the page said "unknown" for good. | The page asks again every 30 seconds, and when the connection returns, until it knows. Then it says what happened and shows the receipt. The purchase is never sent again. |
| After "too many requests", the market stayed empty until a reload. | The page loads it by itself once the limit ends. |
| A checkpoint that couldn't be loaded was called "could not be verified", which sounds like tampering. | It says "could not be loaded". A checkpoint that fails its check is still called that. |
| On the storefront, Oja's address in the assistant's answer was plain text. | That one address, exactly as in `config.js`, is a link. An address with anything added stays text, so an answer can't turn a visitor's maximum into a link this way. |

**What stays:** the arbiter, the runtime copies, the CSP, the agent networks and their instructions, and the confirmation itself: the same questions, the same two choices, and focus still starts on the heading.

**Checks that changed.** Two shared browser checks had to learn about the new pages. The buttons now lie over some of the box's text, so the contrast check also looks with the box scrolled to its end. Shift+Tab from the chat's input now reaches the links in the answers before the conversation, so the keyboard check steps past them. Both checks still fail on their deliberate breakages.

**Evidence:** red first ([red](red.txt)); all unit tests ([green](green.txt)); [Oja](oja.txt) and [the storefront](tundolari.txt) in Chromium, Firefox and WebKit, with slow-network loads; each protection broken in turn ([Oja](oja-controls.txt), [storefront](tundolari-controls.txt)); the storefront asking Oja across two sites ([crosssite](crosssite.txt)). All with the scripted model.

**Release:** live on staging ([results](../red-team/staging-results.md)) and on production ([results](../red-team/production-results.md)) since 1 Jan 2027. Oja and the storefront each deploy in two steps (runbook R8). Undo: deploy the previous build.
