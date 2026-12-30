# Results: the deal instrument (30 Dec 2026)

Branch `deal-instrument`, from `main` at `8a5ba84`. Nothing was pushed, deployed or migrated. The [plan](plan.md) stands; what changed on the way is below.

## Acceptance

| Asked | Result |
| --- | --- |
| Someone new can say what it does after ten seconds | **Not tested.** It needs a person who hasn't seen it |
| ₦80,000 to ₦78,500 leaves ₦83,200; ₦78,400 gives ₦81,600 | Pass, 3 browsers and unit tests |
| Buyer's view: the hidden limit changes nothing in the picture | Pass. Every limit with the same outcome gives the same document, frames included, and the same pixels, with and without an agreement (tightened after the owner's question, below) |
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
| No change in `arbiter/src/`, `verify.js`, `brand/`, `sites/`, `design/components.css` | Pass; `brand/README.md` has the one line that the owner approved |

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

## After the owner's answers (30 Dec 2026)

**Decided:** the example receipt is `rct_KF7Qt8z4X2JKeTrT` (production only); `brand/README.md` names the capitals in the footer; staging is approved, production and merging are not.

**The owner asked for one more look at the buyer's view, and it did tell hidden limits apart.** The earlier check compared the picture, and only for limits moved after the switch. Found and fixed:

| Where | What it told | Now |
| --- | --- | --- |
| `d` and `transform` of the hidden leg and foot | the limit at the moment of the switch, to anyone who reads the page's elements | both attributes are removed |
| The pointer | the hidden foot could still be found: the grab cursor appeared exactly over it (`pointer-events: stroke` ignores `visibility`) | the parts aren't displayed at all |
| "You moved the seller's limit by ₦1,500", on the page and in the live region | how far the hidden limit is from where it was; "is back where it was" told the same | in the buyer's view: "You moved the seller's limit." and what the price did |
| The first frames after the switch, if the legs were still falling | the halfway point, and so the hidden limit | the buyer's view is there at once |
| The amount beside each slider (`output` is a live region) | nothing new, but a screen reader could read it out at every movement, beside the one summary | silent; the slider itself says its amount |

The new case tries all 177 seller's limits with three buyer's limits, moved before and after the switch, and compares the whole document except the seller's own amount. [Red before the fix](evidence/leak-red.txt). Each leak that can come back alone has its own breakage.

**The example:** one ordinary request and check. The valid case is tested with a record of the same number, signed by the test's own key. The real one was read from production once and is valid with the key pinned for production (`verify-receipt.mjs`).

**Every suite on `5e254ef`** (main `9c5cc24` merged, 30 Dec 2026), one harness at a time, exit 0 each: `npm test` (734 of 734), `test:m2`, `test:migrations-d1`, `test:worker`, the upstream linking and runtime tests, the runtime's diff, both guards, the network check, the design build, the history secret scan; in browsers `page` with the read-only rehearsal, `browser_check`, `crosssite`, `interop`, `quickstart`, `oja` and `tundolari`, and the deliberate breakages of `page`, `interop`, `quickstart`, `oja` and `tundolari`. The first `npm test` ended with 1 although all 734 passed: its guard saw the shared `.git/config` change, because another session made two worktrees at that moment. Alone it ended with 0.

**Undo:** the branch isn't merged; after a deploy, `wrangler rollback` to the version before. No data, schema, price or receipt changes.

# Second round (30 Dec 2026): less text, more action

**Words that show in `main`:** 621 on the page that is live on production, 770 after the first round, 107 now, 116 after some deals, 147 at most (with a valid receipt as well), all by the same count. Labels, buttons, amounts, code and folded text aren't counted; "The fine print" is.

**Sizes:** all files of a first visit 73.3 KB of 80 (was 74.1), the style 6.7 KB of 8 (was 7.6), `name.js` 2.1 KB, all compressed. As they travel in the load check: 76.7 KB, main content at 0.88 s on emulated 3G.

**The name's cost:** its script takes 3.0 ms a frame (median) on a phone screen with the processor slowed six times, and every frame arrives in time (17 ms), with a finger on it and rings travelling. On a 1280 px screen of density 2, slowed four times, 22 ms between frames. No squares had to go. This is Chromium's own slowdown, not a real phone.

**Loading and response** on the phone profile: the largest text at 0.65 s, no layout shift, the slowest of 13 or 14 presses 64 ms at most in [three runs](evidence/vitals-round2.txt). A run before them had one press of 200 ms, which didn't come back.

**Every suite, exit 0 each** (30 Dec 2026), one harness at a time: on `3a0bd03` `test:m2`, `test:migrations-d1`, `test:worker`, the upstream linking and runtime tests, the runtime's diff, both guards, the network check, the design build, the history secret scan, `browser_check`, `crosssite`, `interop` and `quickstart` with their breakages; on `035f829`, which changed only two shared checks, `npm test` (741 of 741), and `page` with the read-only rehearsal, `oja` and `tundolari`, each with its breakages. The first full run failed in those three, for the two reasons under "Tests changed in this round".

## What the second round's own checks found

- **"Make another deal" slid away.** Two buttons came after the first press, and the next press in the same place was "Open it". Now all three are there from the start.
- **A valid receipt made a request** for the picture of the seal, which had moved out of the page's end. It loads with the page again, so checking a pasted receipt still sends nothing.
- **The band could pass the end of the line** for limits near ₦72,000. The hunt's line is a little longer on both sides.
- **The squares didn't glow lighter in light mode**: `--mark` is the liquid's own purple there. They use a mix of `--primary` and `--primary-foreground`.
- At 320 px the last sentence wrapped and pushed the buttons down; the price stood 2 px over the edge in Firefox; table heads were 12 px.

## Changed in the owner's script for the name

The behaviour is as given. Added: it goes back to the plain name if the squares can't be made, it follows a change of the "less motion" setting while the page is open, a rebuild clears rings and stretch, and the lighter purple above. Left out: the function's return value, because the checks look from outside (pixels and frames).

## Tests changed in this round

- `deal.test.mjs`: the buyer's view and its sentences are gone with the switch; in their place every limit that can be sealed (177), 200 deals each, against the real rule.
- `page.test.mjs`: the word count, one heading and one fine print per screen, what is never folded, claims, and the name. The bound's example is checked against the rule as before; the drawings that stood beside it are gone.
- `page_check.py`: 48 cases (were 42) and 59 breakages (were 48). The movement checks now pull a foot, because a slider is only for keys. "Under the thumb" puts the unseen slider on top for the test.
- `design/tests/page_checks.py`, shared with Oja and the storefront: a control that can't be seen itself may name the part that shows its focus, which must be in view and on top; a link over two lines is looked for at its first line. Both sites' checks run it, and the first full run of the suites failed in them, because they use the same probe without naming a stand-in; it takes that now.
- `design/tests/load_check.py`: the arbiter's page counts as usable when the newest checkpoint can be copied, which needs the keys and a checked signature. It was the key table, which is in the fine print now.

## Staging, second round (30 Dec 2026, 02:23 to 02:37 UTC)

Runbook R8's two steps, from `95318ab`. `main` had moved on (#89, the quantity cap, and #90). It was **not** merged in first, because #89's staging list waits for its own approval; the Worker's code and settings are the ones that staging had before.

- Files first: version `08050e02-c35d-4056-989d-1a7d9e5aaafe`. Then the page: `d048e2df-5e99-4882-abb0-5ceedccb037a`, folder `/ui/v/67bc4c94fc3315f8/`. After each: every file as built, every header rule served, `/health` ok.
- A watcher during the switch: 53 visits got the old page, 10 the new one, none a file of another version.
- The read-only check: Chromium and WebKit 10 of 10. **Firefox 8 of 10 at first:** two cases in a row waited over 8 s for the page itself. Then 12 fresh loads took 1.0 to 1.8 s and the whole Firefox run passed 10 of 10. The cause is unknown; both timeouts fell within the same 16 seconds.
- The load check from GitHub's runner (emulated 3G): 78.2 KB of 80 as deployed, main content at 1.00 s, usable at 1.73 s. **1.8 KB is what's left**, so the next addition has to remove something.
- Undo: in `arbiter/`, `npx wrangler rollback a6d832ff-8744-4dcf-9266-3af70ad53d1a --env staging` (the first round), or `414f8938-515a-4b37-a21e-698f69c7b7f3` (before this branch).

Production is untouched: `fc8ad6b`, version `67af4037-f441-4344-97d2-7867b31667ac`.

**For #89's staging list:** it names `414f8938…` as the version it expects and `/ui/v/5436a201222f58ce/` as the page's folder, and its single deploy counts on the page not changing. Both are different now. A deploy of `main` to staging also brings the old page back until this branch is merged.

**Still open:** the owner's test on a phone and with a screen reader ([checklist](owner-check.md)). Not tested so far: a real phone, real Safari, a real screen reader, and whether somebody new understands the first two screens in ten seconds.

## `main` merged in (30 Dec 2026)

At the owner's request, `6afbb58` takes in #89 (at most ten units per bid; five negotiations per item a day on production, 20 on staging) and #90 (the wider secret scan). No conflicts. The Worker's code and settings and both other sites are the same as on `main`. The page needed no change: it reads the daily limit from the arbiter that serves it, so it says 5 on production and 20 on staging. It doesn't mention the ten units.

Every suite passed again on `6afbb58`, exit 0 each: `npm test` 758 of 758, `test:m2`, `test:migrations-d1`, `test:worker`, the upstream tests, the runtime's diff, the guards, the network check, the design build, the history secret scan, and `page` (with the read-only rehearsal), `browser`, `crosssite`, `interop`, `quickstart`, `oja` and `tundolari`, with the deliberate breakages of those that have them.

Nothing was deployed: staging still runs `95318ab`, without #89. From here the main session does all deployments, and #91 stays a draft until the owner's own test.

# "One call away": the owner's notes (30 Dec 2026)

1. **A comment above each example** says whose goods they are: "Catalogue: Oja’s demo market. Any site can list its own goods." It stands in the block but isn't copied, because the MCP settings are JSON, which has no comments. That sellers need a key from the operator stays in the fine print.
2. **JavaScript and HTTP ask for the same thing:** 2 bags of rice, at most ₦176,000, with the unit beside the number (naira in one, kobo in the other). **Only the hours differ, 48 and 72:** the arbiter answers the same question from one address once (409 `identical_terms`), so a visitor who tried both would get an error on the second. Each example says how to ask again.
3. **The public production arbiter** is the address in every example, and "or run your own" the link under them. The fine print says what that costs: asking uses no stock but stays in the log for good; 10 units a bid, 5 bids per item a day. A test reads both numbers from production's settings. They become true on production with the next deploy.
4. **No line is broken.** Every line is at most 66 characters, so on a wide screen nothing scrolls; on a phone each block scrolls by itself, by keyboard too.

**The quickstart changed with it,** because its blocks are the ones that tests run against a local arbiter, and the page's must be the same but for the address.

**Size:** 77.1 KB of 80 for a first visit in the load check here, against 76.7 before.

**Found on the way:** a command wider than its box left axe unable to measure its contrast ([red](evidence/one-call-page-red.txt)). The box has its own background now, of the same colour; tried with a colour that is too light, axe reports it in all three browsers. An older breakage looked for a sentence that is gone, and two new ones were wrong at first; each now fails for the reason it names.

**Found on staging, in a picture and by no check:** with its own background, the box covered the top 4 px of the "Copy" button under it, in WebKit only, so on every iPhone. The button overlapped the box by a negative margin, and WebKit paints a box that scrolls after what stands beside it. The margin is gone. The check now looks at the four edges of every button in this section ([red](evidence/one-call-covered-red.txt)).

**Evidence:** [red tests](evidence/one-call-red.txt), [the page in three browsers](evidence/one-call-page.txt), 49 of 49 each.
