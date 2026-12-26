# The arbiter page in the new design

**Tier:** critical for the one policy line, standard for the rest. **Status:** 25 Dec 2026: built and checked locally in Chrome and Firefox. **Not deployed.** Plan: [`plan.md`](plan.md), PR 2.

![The page before and now, in light and dark](pictures/pr2-desktop.webp)
![The page on a phone](pictures/pr2-phone.webp)

## What changed

- The page uses OpenArbiter's purple theme, the owner's marks and the two self-hosted fonts. It follows the device's light or dark setting.
- It says "OpenArbiter", shows "Demo: no real payment" in view at all times, and keeps "Settlement is simulated" on the first screen.
- New drawing: two sealed limits meeting at one price. A test works the price out with the real pricing code.
- **Policy:** `font-src 'self'` added (owner, 25 Dec). Nothing else in it changed.
- **Not changed:** `page.js`, `verify.js`, the addresses it reads, the JSON that programs get, and every id the script uses.

## Checks

| Check | Result |
| --- | --- |
| Unit tests, written first: 11 failed before the change ([red run](evidence/pr2-red.txt)) | All pass |
| [Page check](evidence/pr3-page-check.txt): 22 cases each in Chromium, Firefox and WebKit, 0 policy violations | 66 of 66 |
| [The page broken on purpose](evidence/pr3-page-controls.txt), 19 ways in each browser; each must fail for the reason it names | 57 of 57 noticed |
| First visit on an emulated 3G network (1.6 Mbit/s, 300 ms round trip) | 68 KB (73 KB counted properly: [correction](oja.md#correction-the-sizes-in-these-records)) of 80 KB; main content after 0.8 s (limit 2.5), usable after 1.7 s (limit 5) |

New browser cases: axe in light and dark at 1280 and 390 px, with a valid and a refused receipt; a keyboard walk over every control; reduced motion; 320 px, 200% zoom and 200% text; both fonts loaded; the banner in view wherever the page is scrolled.

They found three problems that the prototype had, now fixed:

1. On a phone the banner covered the "Skip to the content" link.
2. With text at 200%, Chrome scrolled sideways because of one long link.
3. On a phone the command in "What this check proves" scrolled sideways where a keyboard couldn't reach it. It wraps now.

## Two findings about the tests

- **CI failed once on this page, by a fault in the test.** The keyboard walk pressed Tab with no gap at all, and Firefox then sometimes drops the scroll to the focused control: 5 of 77 walks. With one drawn frame between presses, as with a real keyboard, it was 0 of 179. The test now waits for a frame.
- In WebKit, Playwright's own screenshots add a `<style>` that the policy refuses. The page has no violation; pictures are now taken after that check.

## Not checked

A real screen reader (the owner's Orca pass is planned on staging) and Safari on a real Apple device: WebKit on Linux is the same engine, not the same browser. The slow network is emulated, without packet loss or the round trips of a new HTTPS connection. axe finds only some accessibility problems.

## Undo

Redeploy the previous version. No data, price, receipt or address changes.
