# Oja in the new design

**Tier:** critical for the policy line and the build script, standard for the rest. **Status:** 25 Dec 2026: built and checked locally in Chromium, Firefox and WebKit. **Not deployed.** Plan: [`plan.md`](plan.md), PR 3. Colours: [`palettes.md`](palettes.md), approved by the owner on 25 Dec.

![The market before and now, in light and dark](pictures/pr4-desktop.webp)
![A phone: the market, a deal, the chat and the seller page](pictures/pr4-phone.webp)

## What changed

- Oja's own theme: terracotta on warm cream, Bricolage Grotesque for headings and Inter for text, both self-hosted. It follows the device's light or dark setting.
- The badge "Prices by OpenArbiter" on white, with the owner's purple seal. It leads to the arbiter that the page uses; `build:oja` fills in each environment's address and refuses a build whose badge leads elsewhere.
- A "Skip to the content" link on both pages, two buttons under the headline, and the seller's table scrolls inside itself on a phone.
- The chat panel is restyled from outside, in `assistant.css`. `runtime/` is unchanged.
- **Policy:** `font-src 'self'` on the four page rules (owner, 25 Dec). Nothing else changed, and the bridge's policy is the same as before.
- **Not changed:** the scripts, the ids they use, what the assistant is told, prices, receipts and the bridge.

**Deploy the arbiter's page first.** Until an arbiter has it, the badge there leads to its JSON.

## Checks

| Check | Result |
| --- | --- |
| Unit tests, written first: 12 failed before the change ([red run](evidence/pr4-red.txt)) | All pass |
| [Design check](evidence/pr4-design-check.txt): 12 cases each in Chromium, Firefox and WebKit, 0 policy violations | 36 of 36 |
| [The site broken on purpose](evidence/pr4-design-controls.txt), 15 ways in each browser; each must fail for the reason it names | 45 of 45 noticed |
| First visit on an emulated 3G network, market | 90 KB (94 KB counted properly: [correction](oja.md#correction-the-sizes-in-these-records)) of 95 KB; main content after 0.9 s (limit 2.5), usable after 2.2 s (limit 5) |
| The same, seller page | 61 KB (63 KB counted properly: [correction](oja.md#correction-the-sizes-in-these-records)) of 70 KB; 0.8 s and 1.6 s |
| Existing checks on the new page: `browser_check.py`, two sites, spec §6 | Pass |
| Upstream's Stage 1 conformance check on the local site ([output](evidence/pr4-conformance.txt)) | PASS. It skips its real-model request, as no key is set |

The design check goes through a whole deal, a refused repeat, the chat with its confirm box and settings, and the seller page signed in, with axe in light and dark at 1280 and 390 px. It also covers a keyboard walk over every control, the confirm box by keyboard, reduced motion, 320 px, 200% zoom, 200% text, the fonts, the banner and the badge.

It found these, now fixed:

1. With text at 200%, or on a 320 px phone, the item cards were wider than the page. The number of columns now follows the text size.
2. The chat styles used two variables that the new build doesn't define, so the chat would have fallen back to a system font. A test now checks that every variable used has a value.

## On a slow network the assistant comes later than the market

"Usable" above means that the market's items are there and the form works. In this PR the assistant was ready only after **5.2 s**, a little over the 5 s set for a page, and just as late as before the redesign. The runtime's files loaded one after another, each found only when the one before had arrived.

**Fixed in a later PR** (allowed by the owner on 25 Dec 2026): each page's head now lists every script it needs (`modulepreload`), so the browser asks for them at once. No policy change, and nothing more is downloaded.

| First visit on the emulated 3G network | Before ([red](evidence/preload-red.txt)) | After ([Oja](evidence/preload-oja.txt), [storefront](evidence/preload-tundolari.txt)) |
| --- | --- | --- |
| Oja: market usable | 2.2 s | 1.7 s |
| Oja: assistant ready | 5.1 s, over the limit | 4.6 s |
| Storefront: assistant ready | 4.7 s | 4.2 s |

`node scripts/preloads.mjs` writes the list from the pages' real imports, and a unit test fails when it is out of date, for example after replacing the runtime. CI now times Oja's assistant too, against the same 5 s. Loading the runtime's files with a lower priority was tried and gained nothing.

## Correction: the sizes in these records

Until 25 Dec 2026 the slow-network check counted some files as 0 bytes, most often the page's own HTML: Chromium reports their size only once they have arrived. So the sizes in the earlier records and PRs were too low. Counted properly:

| First visit, own files | Recorded | Really | Budget |
| --- | --- | --- | --- |
| Arbiter page | 68 KB | 73 KB | 80 KB |
| Oja's market | 91 KB | 95.2 KB, **0.2 over**; now 94 KB | 95 KB |
| Oja's seller page | 61 KB | 63 KB | 70 KB |
| Storefront | 65 KB | 68 KB | 75 KB |

The budgets stay as they were. Oja is back under its own because the script that manages the counting price now loads with the counter, when the visitor enters the first field. **Under 1 KB is left on Oja's market page:** the next thing added there needs something else to go. The unit tests' sum of file sizes was right all along; it compresses harder than a live server.

## A crash in Firefox, not caused by this page

After a deal, Playwright's Firefox 159 ends the page with a segmentation fault as soon as a script reads the property `ariaLabelledByElements`. The page before the redesign does the same. Nothing we serve reads it, so a visitor's deal isn't affected; axe does read it. In the check only, Firefox gets a stand-in for that property, and all of axe's rules still run.

I don't know whether the released Firefox does it too, or whether a screen reader there meets the same fault. **Please make a deal in Firefox with Orca on** when Oja is on staging.

The chat's conversation can be reached and scrolled by keyboard in Safari too since the follow-up in [`storefront.md`](storefront.md#a-long-conversation-by-keyboard).

## Not checked

A real screen reader, Safari on a real Apple device, and the assistant with a real model on the new page. The slow network is emulated. axe finds only some accessibility problems. The market page has about 5 KB of its budget left, and NumberFlow (4.6 KB) will use nearly all of it.

## Undo

Redeploy the previous version. No data, price, receipt or address changes.
