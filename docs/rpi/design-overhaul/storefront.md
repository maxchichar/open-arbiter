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
| First visit on an emulated 3G network | 65 KB of 75 KB; main content after 0.8 s (limit 2.5), assistant ready after 4.7 s (limit 5) |
| Existing checks on the new page: two sites, spec §6 and its controls | Pass |
| Upstream's Stage 1 conformance check on the local site ([output](evidence/pr5-conformance.txt)) | PASS. It skips its real-model request, as no key is set |

The design check asks a question, declines Oja's card, asks again and allows it, then opens the assistant's settings, with axe in light and dark. It also answers the card with the keyboard alone, and covers a keyboard walk over every control, reduced motion, 320 px, 200% zoom, 200% text, the fonts, the banner, the badge and the not-found page.

The page's own text and the link to Oja need no script, so "usable" here means the assistant, which comes last. 4.7 s is close to the limit, but steady: repeated runs were all between 4.67 and 4.72 s.

## Known gap: a long conversation in Safari, by keyboard

Once the conversation is long enough to scroll, Shift+Tab from the text box reaches it in Chrome and Firefox, and the arrow keys scroll it. **In WebKit, Safari's engine, the keyboard can't reach it,** so earlier messages can't be read back that way. A mouse, a finger and the latest message are fine.

The list belongs to the upstream runtime, which we never edit, and CSS can't fix it. Oja uses the same runtime, so it has the same gap. The check expects the gap in WebKit and fails when it's gone, so the note can't go stale. Two ways to close it:

1. One attribute (`tabindex="0"`) set from each site's own `site.js`. This goes further than the owner's rule for the chat panel (CSS and theme only), so it needs the owner's word.
2. Report it upstream.

## Not checked

A real screen reader, Safari on a real Apple device, and the assistant with a real model on the new page. The slow network is emulated. axe finds only some accessibility problems.

## Undo

Redeploy the previous version. No data, price, receipt or address changes.
