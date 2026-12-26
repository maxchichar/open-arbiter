# The Tundolari storefront in the new design

**Tier:** critical for the policy line and the build script, standard for the rest. **Status:** 25 Dec 2026: built and checked locally in Chromium, Firefox and WebKit. **Not deployed.** Plan: [`plan.md`](plan.md), PR 4. Colours: [`palettes.md`](palettes.md), approved by the owner on 25 Dec.

![The storefront before and now, in light and dark](pictures/pr5-desktop.webp)
![A phone: the page in light and dark, and a question to Oja](pictures/pr5-phone.webp)

## What changed

- The storefront's own theme: deep green and earth, Fraunces for headings and Work Sans for text, both self-hosted. It follows the device's light or dark setting.
- The badge "Prices by OpenArbiter" under "How to buy", on white, with the owner's purple seal. `build:tundolari` fills in the address of the arbiter that Oja uses in that environment, and refuses a build whose badge leads elsewhere.
- A "Skip to the content" link. The not-found page has the design and the demo banner, which it didn't have.
- The assistant's main colour in `agent-manifest.json` is the approved green.
- **Policy:** `font-src 'self'` on the two page rules (owner, 25 Dec). Nothing else changed, and the bridge's policy is the same as before.
- **Not changed:** the scripts, what the assistant is told, `runtime/`, and what the page asks Oja.

**The storefront still can't read the arbiter (S1-4).** The badge is a link that a visitor may follow. The policy names no arbiter, and tests allow its address in that one link and nowhere else.

**Deploy the arbiter's page first,** or the badge leads to its JSON.

## Checks

| Check | Result |
| --- | --- |
| Unit tests, written first: 9 failed before the change ([red run](evidence/pr5-red.txt)) | All pass |
| [Design check](evidence/pr5-design-check.txt): 10 cases each in Chromium, Firefox and WebKit, 0 policy violations | 30 of 30 |
| [The page broken on purpose](evidence/pr5-design-controls.txt), 14 ways in each browser; each must fail for the reason it names | 42 of 42 noticed |
| First visit on an emulated 3G network | 65 KB (68 KB counted properly: [correction](oja.md#correction-the-sizes-in-these-records)) of 75 KB; main content after 0.8 s (limit 2.5), assistant ready after 4.7 s (limit 5) |
| Existing checks on the new page: two sites, spec §6 and its controls | Pass |
| Upstream's Stage 1 conformance check on the local site ([output](evidence/pr5-conformance.txt)) | PASS. It skips its real-model request, as no key is set |

The design check asks a question, declines Oja's card, asks again and allows it, then opens the assistant's settings, with axe in light and dark. It also answers the card with the keyboard alone, and covers a keyboard walk over every control, reduced motion, 320 px, 200% zoom, 200% text, the fonts, the banner, the badge and the not-found page.

The page's own text and the link to Oja need no script, so "usable" here means the assistant, which comes last. 4.7 s is close to the limit, but steady: repeated runs were all between 4.67 and 4.72 s.

## A long conversation, by keyboard

Once the conversation is long enough to scroll, Shift+Tab from the text box should reach it, and the arrow keys should scroll it. Safari leaves a scrolling area out of the Tab order unless the page asks for it, and the upstream runtime doesn't. So each site's `site.js` sets one attribute, `tabindex="0"`, on the runtime's conversation list. This goes further than the owner's rule for the chat panel (CSS and theme only); the owner allowed this one attribute on 25 Dec 2026. The runtime's files are not edited.

- Red first: [unit](evidence/safari-red-unit.txt), and [in the browsers](evidence/safari-red-oja.txt), where WebKit couldn't reach the list and axe reported it on a long conversation in Chromium and Firefox too.
- Now [Oja's check](evidence/safari-oja.txt) and [the storefront's](evidence/safari-tundolari.txt) pass in all three browsers, and setting `-1` instead is noticed in each ([Oja](evidence/safari-oja-controls.txt), [storefront](evidence/safari-tundolari-controls.txt)).
- It is on the upstream issue list (`docs/production-plan.md`, P8.5). If the runtime sets it, a unit test asks whether our line can go.

The conversation is now a stop in the Tab order also while it is short. A screen reader reads its messages there; it has no name of its own.

## Not checked

A real screen reader, Safari on a real Apple device, and the assistant with a real model on the new page. The slow network is emulated. axe finds only some accessibility problems.

## Undo

Redeploy the previous version. No data, price, receipt or address changes.
