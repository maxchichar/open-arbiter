# Results: the deal instrument (30 Dec 2026)

Branch `deal-instrument`, from `main` at `8a5ba84`. Nothing was pushed, deployed or migrated. The [plan](plan.md) stands; what changed on the way is below.

## Acceptance

| Asked | Result |
| --- | --- |
| Someone new can say what it does after ten seconds | **Not tested.** It needs a person who hasn't seen it |
| ₦80,000 to ₦78,500 leaves ₦83,200; ₦78,400 gives ₦81,600 | Pass, 3 browsers and unit tests |
| Buyer's view: the hidden limit changes nothing in the picture | Pass. No attribute written, and the picture is the same pixel for pixel, with and without an agreement |
| Arrow keys, Home, End, Page Up and Down on both sliders; the amount and one summary per change for a screen reader | Pass for the keys, `aria-valuetext` and one announcement. **Not tested** with a real screen reader |
| Reduced motion: nothing travels | Pass |
| Footer name reads in light and dark at 320 and 1920 px, loops without a jump, stops off screen, stops by mouse, touch and key | Pass. The loop is checked by geometry: each wave moves by exactly one wavelength. Legibility judged from pictures |
| JavaScript off: a correct drawing and an explanation | Pass |
| No policy violation in three browsers | Pass |
| Text 4.5:1 and meaningful edges 3:1, the band included | Pass, light and dark (axe, and by measurement where axe can't judge) |
| No sideways scroll at 320 px; targets of 44 px | Pass |
| First visit at most 80 KB, style at most 8 KB | 74.1 KB; 7.6 KB |
| LCP under 2.5 s, INP under 200 ms, CLS under 0.1 on a slowed phone | 1.24 s, 96 ms and 0 ([vitals.txt](evidence/vitals.txt)): emulated in Chromium against a local arbiter, not on a real phone |
| Every honest sentence still there | Pass |
| A program gets the same JSON at the root | Pass; `arbiter/src/` is unchanged |
| No change in `arbiter/src/`, `verify.js`, `brand/`, `sites/`, `design/components.css` | Pass |

Evidence: [unit tests](evidence/npm-test.txt), [page in three browsers, headers and load](evidence/page.txt), [43 deliberate breakages, all noticed](evidence/page-controls.txt), [the read-only check for a deployed arbiter, rehearsed](evidence/page-rehearse.txt). A finger is emulated, and only in Chromium. Safari on a real iPhone is **not tested**.

## What the work found

- **A leak in the starting code** (plan.md): "No agreement" in the buyer's view showed where the hidden limit was.
- **Touch dragging broke after 12 px.** Chromium ignores `touch-action` on a group inside an SVG, so the browser took the finger to scroll. A mouse never shows this. The feet now refuse the touch's default as well.
- **The hidden foot was still being moved** while invisible, which made Chromium repaint around it. In the buyer's view it is no longer written at all.
- **A price step's first frame ran backwards** when the frame's own time was earlier than the event's.
- **The sentence was wrong when a slider moved without focus**, as a screen reader on a phone can do.

## Tests changed, and why

- `page.test.mjs`: the file list has two more files; the checks for sinks and network calls run on `page.js`, `deal.js` and `mechanism.js`, with more patterns, and the last two may contain no `fetch` or address at all. The drawing's test finds each mark by its amount and now also checks the sliders, the legs, the band, the sentence and the price's place. The bound's test derives both bands from the price rule. New: the commands against the quickstart, the preloads, the waves, the style's 8 KB.
- `deal.test.mjs` is new: the built rule matches its source, and `learned()` is exact against `resolve()`.
- `page_check.py`: one field where there were two, so "hello" is now a wrong number and `{ hello` is not JSON. The newest-check case no longer waits for a button that was disabled, because a second check must be possible. The hostile title allows the seal's picture and nothing else. 18 new cases and their breakages. The first full run of the breakages (30 Dec) missed two in Firefox and WebKit: one no longer matched the changed style, and one relied on axe, which there takes a placeholder for a label. The first is updated; the second now belongs to the case that counts labels itself. Only the breakages and one message changed after the rehearsal was saved.
- `check-headers.mjs` and `hashed.mjs`: the two new files.
- `design.test.mjs`: DESIGN.md has the theme's values.

## Sources

Opened: the frontend-design, d3motion and Lumen-No-Cursor skills; Emil Kowalski's `gestures`, `emil-design-eng` and `break-ui`; Open UI's `AI.md` and two of its recordings; the PlanetScale, Linear, Mercury and Stripe files of awesome-design-md, for DESIGN.md's nine sections. No code was copied. Not opened: Base UI, Radix and the "look at once" list. A true before-and-after slider wasn't in the recordings; a photo slider stood in for it.

## For the owner

1. One production receipt number for "Try an example". The button is left out until then.
2. Whether `brand/README.md` should record the name in capitals at the end of the page as an exception.
3. The deployment (runbook R8, two steps, staging first).

**Undo:** the branch isn't merged; after a deploy, `wrangler rollback` to the version before. No data, schema, price or receipt changes.
