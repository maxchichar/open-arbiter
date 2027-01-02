# No strip of text below a box's buttons

Tier: standard (styles). Found on staging on 1 Jan 2027, in a picture of #93 at 390 × 664.

**What was wrong.** #93 keeps the two buttons of a confirmation box in view while its text scrolls. They stopped 24 px above the box's lower edge, which is its padding, so a strip of cut-off text showed below them, in all three browsers. The buttons could be read and pressed.

**What changes.** The buttons' background reaches the box's lower edge (`design/chat.css`). Nothing else.

**Evidence:** the browser check now looks at that strip: red first ([red](red.txt)); all unit tests ([green](green.txt)); [Oja](oja.txt) and [the storefront](tundolari.txt) in Chromium, Firefox and WebKit; each protection broken in turn, with the new one 45 of 45 in each browser ([oja-controls](oja-controls.txt)).

**Release:** live on staging ([results](../red-team/staging-results.md)) and on production ([results](../red-team/production-results.md)) since 1 Jan 2027. Oja and the storefront, two steps each. Undo: deploy the previous build.
