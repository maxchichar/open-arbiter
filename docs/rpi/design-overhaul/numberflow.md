# The best offer's price counts down (NumberFlow)

**Tier:** critical for the policy line, standard for the rest. **Status:** 25 Dec 2026: built and checked locally in Chromium, Firefox and WebKit. **Not deployed.** Plan: [`plan.md`](plan.md), PR 5, decision D3.

![Halfway through the count, and after it, in Chromium, WebKit (dark) and Firefox](pictures/pr6-count.webp)

## What changed

When offers arrive, the best one's price counts from the list price down to the offer, once, in 0.9 s.

- **The plain price is in the page from the start** and is what a screen reader hears. The moving number is drawn over it and then removed. If anything goes wrong, the plain price is what stays.
- It doesn't count for a visitor who asked for less motion, in a hidden tab, or a second time when the page redraws.
- It is fetched when the visitor enters their first field, and since the preload PR so is the small script that manages it (`js/price-count.js`). If it hasn't arrived when the offer does, the price doesn't count, then or later: a price already shown never jumps back up.
- **Policy:** one more hash in `style-src-elem` on Oja's four page rules, for exactly NumberFlow 0.6.2's stylesheet (owner, 25 Dec). A test recomputes it from the pinned package. Nothing else changed; the bridge and the storefront are the same as before.
- `js/number-flow.js` is built by `node scripts/number-flow.mjs` from the npm package, because browsers can't load the package as published. A test compares the two. MIT, with both licence texts in the file.
- `formatAmount` writes every amount as before. Its currency formats are now shared with the counter, and a test compares the two in every currency.

**Not changed:** prices, how they are computed, the arbiter, receipts, the confirm box and the assistant.

## Checks

| Check | Result |
| --- | --- |
| Unit tests, written first ([red run](evidence/pr6-red.txt)) | All pass |
| [Design check](evidence/pr6-design-check.txt): 14 cases each in Chromium, Firefox and WebKit, 2 of them new, 0 policy violations | 42 of 42 |
| [The site broken on purpose](evidence/pr6-design-controls.txt), 20 ways in each browser, 5 of them new | 60 of 60 noticed |
| First visit on an emulated 3G network | 91 KB (95.2 KB counted properly: [correction](oja.md#correction-the-sizes-in-these-records)) of 95 KB; main content after 0.9 s, usable after 2.2 s |
| All of the page's own files, the counter included (unit test) | 92 KB of 95 KB |
| Existing checks: `browser_check.py`, two sites, spec §6 | Pass |

The new cases look at every frame of the count: the plain price is right all along, only one price shows, and the offer's height and button don't move by more than 1 px.

The two sizes differ because the load test compresses less, as a live server does, and because the counter (5 KB) isn't part of a first visit.

## Undo

Redeploy the previous version, or revert this PR alone: nothing else depends on it.
