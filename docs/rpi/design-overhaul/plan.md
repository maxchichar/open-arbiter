# Design overhaul: one design system, then the arbiter page, Oja and the storefront

**Tier:** critical for the CSP lines, standard for the rest. **Status:** 25 Dec 2026: research and plan done, working prototypes made. **No page in this repository has changed yet, and nothing is deployed.** Request: owner, 25 Dec. Brand: [`brand/README.md`](../../../brand/README.md).

The "after" pictures below are screenshots of working prototypes: copies of the real pages running their real scripts and chat panel against a local arbiter, under today's policies plus the one font line of section 5.

## 0. Decided by the owner on 25 Dec 2026

- D1: the stack without React in the browser. D2: `font-src 'self'` on all three sites, fonts self-hosted. D3: NumberFlow's plain version, last, in its own PR, with its style hash on Oja's pages. D4: #55, #56, #57 and #59 are merged.
- **Purple is OpenArbiter's alone.** The token sheet in section 4 is the arbiter page's. Oja and the storefront get their own palettes and type, proposed in [`palettes.md`](palettes.md), on the same token structure and components. Each shows a "Prices by OpenArbiter" badge that links to the arbiter's public page.
- The pictures of Oja and the storefront in section 7 show the layout. Their purple is out of date: see `palettes.md`.
- The dark apex mark and the dark-mode purples go into `brand/` in their own PR.

## 1. Decisions that were needed

| # | Decision | Recommended | Otherwise |
| --- | --- | --- | --- |
| D1 | The stack | **Tailwind CSS, with shadcn/ui's token names and component styles, on the HTML we have. No React in the visitor's browser** | Full shadcn/ui on React and Base UI: also passes our policies, adds about 108 KB to each page, and means rewriting the scripts that seal and accept bids |
| D2 | `font-src 'self'` on the pages | Yes. Without it self-hosted fonts can't load, because `default-src 'none'` blocks them | System fonts only, so no Space Grotesk or Inter |
| D3 | NumberFlow on Oja's offers | Yes, as the last and separate PR: 4.6 KB and one style hash on Oja's pages | Plain prices. Nothing else depends on it |
| D4 | #55, #56 and #57 | Merge first. The redesign then reads as a change to a reviewed page | Rebase the redesign on them unmerged |

Two proposals about the brand files, which I haven't touched:

- **`openarbiter-apex.svg` has black strokes, so on a dark background only its purple pin and dots show.** A dark version would fix it. Until then the pages use `favicon.svg` in tight spaces, which works on both.
- Dark mode needs a lighter purple for links and focus: `#6D28D9` on black is only 2.8:1. The sheet uses `#C4B5FD` and `#A78BFA`; I suggest adding them to `brand/README.md`.

## 2. What is true today

| Fact | So |
| --- | --- |
| Three hand-written static sites, no framework, about 11 to 29 KB of our own files per page (compressed). The chat runtime adds 108 KB on Oja and the storefront | A framework would be the largest thing we write |
| Page scripts find elements by `id` and build cards with plain DOM calls. The browser, cross-site, interop and injection tests drive the same ids | Keep every id, form, dialog and message. Change styles and layout |
| The runtime puts its own `<style>` in the page, allowed by hash. Tailwind's rules sit in cascade layers, and rules outside a layer win over them | Tailwind's reset doesn't break the chat panel. Our chat rules stay outside layers in `assistant.css` |
| The runtime has colour variables (`--ns-*`), but writes about 60 colours directly, most of them for a light page, and takes its main colour from `theme.primary` in each `agent-manifest.json` | Dark mode needs CSS for those colours, and both manifests change that one value. `runtime/` isn't touched |
| Neither font's usual Latin file has ₦ (U+20A6) | We cut our own files, with ₦ and the letters of Yoruba, Igbo and Hausa names |
| The pages say "Open Arbiter"; the brand says "OpenArbiter" | Fixed on the pages. The receipts' mechanism name doesn't change |

## 3. The stack, and why

Skills followed: `interface-forge` at `da70c1c` and `pick-ui-library` (in `emilkowalski/skills`) at `82d613b`, both MIT. The second one names Base UI, Sonner, NumberFlow and cmdk for these jobs, so I tried exactly those, and Radix, in Chrome and Firefox under both of our real policies. The result was the same in both browsers ([evidence](evidence/)).

| Library (licence) | Under our policies | Compressed size with what it needs | Verdict |
| --- | --- | --- | --- |
| Tailwind CSS 4.3.5 (MIT) | Clean: it makes a plain CSS file at build time | 5 to 7 KB of CSS | **Used**, at build time |
| shadcn/ui (MIT) | Its styles are Tailwind classes that we copy and own | none | **Used** for token names and for the button, card, field, badge and table styles |
| React 19 | Clean | 58 KB | Not needed: no page has state that plain scripts don't already handle |
| Base UI 1.10 (MIT) | Clean, once told not to write `<style>` | 108 KB (dialog and select) | The one to use if a page ever needs React. Our dialog and select are native and already work |
| Radix 1.9 (MIT) | **Fails**: its select writes HTML, which Trusted Types blocks | 90 KB | No |
| Sonner 2.0 (MIT) | Needs two hashes, one of them for an empty `<style>` | 66 KB | No. A message about money should stay next to its form, not fade away |
| NumberFlow for React (MIT) | **Fails**: writes HTML, blocked by Trusted Types, and the page stays empty | 63 KB | No |
| NumberFlow, plain element (MIT) | Clean with one hash | 4.6 KB | **Used** if D3 is yes |
| cmdk 1.1 (MIT) | Breaks the style rule, through Radix's dialog | 77 KB | No: four links don't need a command menu |
| Motion, Aceternity, Magic UI, 21st.dev | Motion is clean; I didn't test the others, which are built on React | 108 KB for Motion | No: one drawing and 20 lines of CSS do it |
| Space Grotesk, Inter (OFL 1.1) | Need D2 | 49 KB for both | **Used**, self-hosted, licence files beside them |
| axe-core 4.14 (MPL 2.0) | Runs in tests only | not shipped | **Used** in the browser checks |

There is one design system. Nothing else is mixed in.

## 4. Direction and token sheet

For a visitor deciding whether to trust a price that a machine worked out, the pages should feel **exact, calm and open**: large plain headings, black on white, purple only where something acts or is signed. The recognisable element is the brand's own idea, two sides meeting at one point. It is drawn once, to scale, with a price that the real pricing code gives for that example.

Colours follow the device's light or dark setting. There is no switch: the arbiter's page promises that it stores nothing.

| Token | Light | Dark | Used for | Contrast on page, light / dark |
| --- | --- | --- | --- | --- |
| `background` | `#FFFFFF` | `#0A0A0A` | Page |  |
| `surface` | `#FAFAFA` | `#111113` | Alternate sections |  |
| `card` | `#FFFFFF` | `#18181B` | Cards, chat, dialogs |  |
| `sunken` | `#F4F4F5` | `#1F1F23` | Badges, replies, hover |  |
| `foreground` | `#0A0A0A` | `#FAFAFA` | Text | 19.8 / 19.0 |
| `muted-foreground` | `#525252` | `#A8A8B0` | Secondary text | 7.8 / 8.4 |
| `border` | `#E4E4E7` | `#2C2C31` | Decorative lines |  |
| `input` | `#8A8A8F` | `#75757D` | Edges of fields and outline buttons (3:1) | 3.4 / 4.3 |
| `primary` | `#6D28D9` | `#6D28D9` | Buttons |  |
| `primary-hover` | `#5B21B6` | `#7C3AED` | Buttons, hovered |  |
| `primary-foreground` | `#FFFFFF` | `#FFFFFF` | Text on buttons | 7.1 / 7.1 on the button |
| `link` | `#5B21B6` | `#C4B5FD` | Links | 9.0 / 10.7 |
| `accent` | `#F5F3FF` | `#1E1433` | Best offer, notes |  |
| `accent-foreground` | `#4C1D95` | `#DDD6FE` | Text on accent | 10.0 / 12.6 on accent |
| `ring` | `#6D28D9` | `#A78BFA` | Focus outline, 3 px (3:1) | 7.1 / 7.3 |
| `success` | `#166534` | `#86EFAC` | Verified, saving | 7.1 / 14.1 |
| `warning` | `#92400E` | `#FCD34D` | Consent, notices | 7.1 / 13.7 |
| `destructive` | `#B91C1C` | `#FCA5A5` | Errors, not valid | 6.5 / 10.4 |
| `band` | `#4C1D95` | `#4C1D95` | Demo banner, the purple section | white text: 11.0 |

47 text and edge pairs are computed for each mode, on every background they are used on. The lowest text pair is 5.7:1 (AA needs 4.5:1), and every field edge and focus outline has at least 3:1 ([evidence](evidence/contrast.txt), values in [`tokens.json`](tokens.json)).

| Kind | Values |
| --- | --- |
| Headings | Space Grotesk 600 to 700, tracking -0.02em. h1 36 to 64 px, h2 26 to 36 px, h3 18 px |
| Body | Inter 400 to 700: 16 px, lead 18 px, small 14 px. Lines up to about 72 characters. Prices use equal-width digits |
| Spacing | Tailwind's 4 px scale: 8, 12, 16, 24, 48, 80, 112. Content up to 1120 px wide |
| Corners | 6, 8 (controls), 12 (cards), 20 (figures) |
| Sizes | Buttons and fields at least 44 px high |
| Motion | Colour changes only, plus one drawing on the arbiter page (0.7 s, once). With reduced motion, neither the drawing nor smooth scrolling runs |

## 5. CSP impact

| Where | Change | Needs |
| --- | --- | --- |
| Arbiter page, Oja's four page rules, the storefront's two | add `font-src 'self'` | D2 |
| Oja's four page rules | add `'sha256-HR6/MuuYfB8aijiNP5MPm3YOR8WqVmL7UkE3Q8OslTs='` to `style-src-elem`: exactly NumberFlow 0.6.2's stylesheet | D3 |
| Bridges, scripts, `connect-src`, Trusted Types, framing | none | |

No `unsafe-inline`, `unsafe-eval` or outside origin is added anywhere, and no new Trusted Types policy. With the font line, the prototypes of the arbiter page and of Oja (through a full deal) had 0 violations in Chrome. **Not run yet:** the storefront and the seller page under their policies, and Firefox. The PRs' own browser checks cover those.

## 6. Size budget (compressed; a test fails above it)

| Page | Today | Prototype | Budget |
| --- | --- | --- | --- |
| Arbiter page | 11 KB | 68 KB | **80 KB** |
| Oja, without the runtime | 29 KB | 84 KB | **95 KB**, NumberFlow included |
| Storefront, without the runtime | 11 KB | 64 KB | **75 KB** |

On every page: CSS up to 8 KB, fonts up to 52 KB in two files (42 KB since 26 Dec, below), framework code 0. Fonts are most of the growth. They load once per site, and text shows in a system font until then.

**26 Dec 2026, fonts cut again** (owner's request: headroom for Oja). They hold ASCII with $, the Latin letters, the Yoruba, Igbo and Hausa letters with their two tone marks, ₦ and €, and the punctuation that the pages and the chat use. 34 signs that no page uses are gone (¢ ¼ ¿ « ↑ ≥ and the like). `design/tests/design.test.mjs` holds the fonts to exactly what the pages use.

| Own files, compressed | Before | Now | Budget |
| --- | --- | --- | --- |
| Arbiter page | 72.7 KB | 62.5 KB | 80 KB |
| **Oja** | 94.3 KB | **84.5 KB** | 95 KB |
| Oja, seller page | 63.4 KB | 53.5 KB | 70 KB |
| Storefront | 67.6 KB | 59.7 KB | 75 KB |

A sample text drawn with the old and the new files is the same to the pixel in all five fonts in Chromium, Firefox and WebKit, with one exception: in Bricolage in Chromium, the space in "Ọ̀ṣ" is 1.25 px wider. A seller's name can hold any other character; the browser then takes it from a system font, as it did for those outside Latin before.

## 7. Before and after

**Arbiter page**

![Arbiter page on a desktop, before and after](pictures/arbiter-desktop.webp)
![Arbiter page on a phone, before and after](pictures/arbiter-phone.webp)

**Oja**

![Oja on a desktop, before and after](pictures/oja-desktop.webp)
![Oja's chat panel, before and after](pictures/oja-chat.webp)
![Oja's confirm box, before and after](pictures/oja-deal.webp)
![Oja on a phone, before and after](pictures/oja-phone.webp)
![Seller page, before and after](pictures/seller-page.webp)

**Tundolari storefront**

![Storefront on a desktop, before and after](pictures/storefront-desktop.webp)
![Storefront on a phone, before and after](pictures/storefront-phone.webp)

"Demo: no real payment" stays in the same element at the top of every page, in white on deep purple (11:1), and stays in view while scrolling. The arbiter page gets it too. On a phone only the banner stays in view, not the menu, which leaves more room for the page.

## 8. Order of PRs

Each starts with tests that fail, and each merge needs the owner's approval.

| # | PR | What | Tests first |
| --- | --- | --- | --- |
| 1 | Design system | `design/`: tokens, component styles, the font files with their licences and the script that cuts them, one build command. Tailwind as a pinned development dependency. No page uses it yet | Every contrast pair; budgets; fonts have ₦; no outside address in the CSS; the built files match their sources |
| 2 | Arbiter page | The new page on top of #56 and #57 | Page test's file list and exact CSP; new wording; accessibility checks |
| 3 | Oja ([record](oja.md)) | Market page, seller page, chat panel, manifest colour | CSP test with `font-src`; accessibility checks through a full deal; chat replies, consent card and dialogs in dark mode |
| 4 | Storefront ([record](storefront.md)) | The same system | The same, in the cross-site check |
| 5 | NumberFlow on offers (D3; [record](numberflow.md)) | The best price counts from list price to offer, once. The plain price stays in the page for tests and screen readers | CSP hash recomputed from the package; reduced motion; the price's text is unchanged |
| 6 | Lists | Staging, then production, for approval | |

After those, two small PRs the owner allowed on 25 Dec 2026: the chat by keyboard in Safari ([record](storefront.md#a-long-conversation-by-keyboard)) and the preload hints ([record](oja.md#on-a-slow-network-the-assistant-comes-later-than-the-market)). Staging list for both sites: [`staging-commands.md`](staging-commands.md).

**Accessibility checks added in 2 to 4,** in Chrome and Firefox: axe in light and dark; a keyboard walk through each page (order, visible focus, nothing trapped, dialogs give focus back); reduced motion; no sideways scrolling at 320 px and at 200% zoom; touch targets.

**What must not change:** `sites/*/runtime/`, any price or arbiter code, what the bridge exposes, element ids, refusal messages, the wording of consent and confirmation, and the existing tests. Three kinds of test do need an edit, made on purpose and shown in the PR: the exact CSP strings, the arbiter page's file list, and the texts that say "Open Arbiter".

**Undo:** every PR is styles, HTML and one manifest value, so going back is a redeploy of the previous version. No migration.

## 9. Evidence so far, and what isn't known

| Check | Result |
| --- | --- |
| Contrast, 47 pairs in each mode | Pass |
| axe on the prototypes: 26 page states in light and dark, desktop and phone | 0 findings. On the arbiter page axe can't judge 6 pieces of text; PR 2 measures those from their real colours |
| A full deal on the new Oja (seal, offer, confirm, receipt) in both modes, desktop and phone | Pass |
| Sideways scrolling at 1280 and 390 px, and at 320 px on the arbiter page | None |
| Keyboard walk, zoom, a real screen reader, Firefox, chat replies and the consent card in dark mode | **Not run** |
| Loading speed on a slow phone network | **Not measured** |

An axe result of 0 isn't proof of WCAG conformance; it finds only some kinds of problem.
