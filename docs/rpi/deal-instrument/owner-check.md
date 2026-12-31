# Your own test: phone and screen reader

Page: <https://open-arbiter-staging.openarbiter.workers.dev/>. It takes about 15 minutes. **Staging has the combined build since 30 Dec 2026, 04:19 UTC:** this page, with your notes on "One call away", and the caps (at most 10 units a bid). No run so far used a real phone, Safari or a screen reader, so note anything that differs, with the phone and browser.

## On the phone, by touch

1. Open the page. Without scrolling, can you see the heading, the price and both round feet?
2. Pull the seller's foot slowly. The foot stays under your finger, the price stands still, then clicks to the next step. The page doesn't scroll while you pull.
3. Pull the feet past each other: "No agreement", in black (white in dark mode), not red.
4. Scroll to "Now try to find it." Press "Make another deal" seven times, fast, without moving your finger. The button stays in place, the phone doesn't zoom, and the band stops at ₦1,600.
5. Press "Open it": the ring drops onto the line, inside the band. Then "Seal a new limit": the band is whole again.
6. Press "Try an example". Staging answers "Not checked": that receipt exists only on production. Then type `rct_I4lxJlRvDzi6qMkK` and press "Check": valid, in green. Press "Change one digit": not valid, with both amounts named.
7. In "One call away.", open JavaScript, HTTP and MCP in turn and swipe a command sideways: only the command moves, not the page, and no word or address is broken in the middle. Press "Copy" and paste it somewhere: the grey comment line isn't in it. **The addresses are production's on purpose, on staging too.** Running one leaves a bid in production's log for good, though no purchase.
8. At the end, run a finger across OPENARBITER: the squares part and return. Then swipe up, starting on the name: the page must scroll.
9. Press "Pause the movement": the name stands still.
10. Switch the phone to dark mode and look at every screen once more. In sunlight too, if you can.
11. Turn on "Reduce motion" (iPhone: Accessibility, Motion; Android: Accessibility, Remove animations) and open the page again: the name is a still picture, and the band jumps instead of gliding.
12. Set the phone's text to its largest size: nothing is cut off, and no button lies over another.

## With a screen reader

VoiceOver on an iPhone (three presses of the side button, if it is set up) or TalkBack on Android.

1. Move by headings. You should hear: Agree on a price. Keep your limit sealed. / Now try to find it. / What it can't hide. / Don't trust it. Check it. / Every step, chained. / One call away.
2. Go to the first slider. You hear whose limit it is and its amount in naira. Swipe up or down: after each move you hear once whether the price moved.
3. In the hunt, press "Make another deal". You hear the number of deals and the band's width, once. You must **not** hear the seller's limit before you press "Open it".
4. Open one "The fine print": it says that it is closed, then open, and its text can be read.
5. Check the receipt from step 6 above. You hear the verdict without looking for it.
6. At the end you hear "OpenArbiter is open source …" and the button "Pause the movement". The large name itself is skipped, because it is only a drawing.

## With somebody who doesn't know the project

Show the first two screens for ten seconds, then ask: "What does this do?" A good answer has both parts: two people agree on a price, and neither sees the other's limit.
