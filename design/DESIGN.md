# OpenArbiter's public page: DESIGN.md

For a person or an agent who changes this page. The values come from [`themes/arbiter.css`](themes/arbiter.css), and the mark's rules from [`brand/README.md`](../brand/README.md); `npm test` compares the values below with both. Oja and the storefront have their own themes, and this file doesn't describe them.

## 1. Visual Theme & Atmosphere

A measuring instrument on a plain page. One drawing carries the product: two sealed limits stand on a price line, two legs meet above it, and one price is the result. The visitor moves a limit and the price stays still. That stillness is the point, so everything around it is quiet: white or near-black ground, thick ink, a lot of empty space.

Few words. A screen has one idea, one object and at most one action: a heading of seven words or so, at most one sentence, the thing itself, large, on the page's axis. At most 150 words show in `main`; a test counts them. The exact claims are in one closed "The fine print" per screen, never deleted.

The price line is the thread. It is the instrument, the hunt for its hidden limit, and the log.

## 2. Color Palette & Roles

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--background` | `#ffffff` | `#0a0a0a` | The page |
| `--surface` | `#fafafa` | `#111113` | Code |
| `--sunken` | `#f4f4f5` | `#1f1f23` | Pressed and hovered quiet controls |
| `--foreground` | `#0a0a0a` | `#fafafa` | Text, and **whatever is sealed**: feet, legs, the closed ring |
| `--muted-foreground` | `#525252` | `#a8a8b0` | Secondary text |
| `--border` | `#e4e4e7` | `#2c2c31` | Hairlines that carry no meaning |
| `--input` | `#8a8a8f` | `#75757d` | Lines that carry meaning: fields, the price line and its marks; the empty glass of the name |
| `--mark` | `#6d28d9` | `#a78bfa` | **What has been made public**: the pin, the band, the log's newest entry |
| `--primary` | `#6d28d9` | `#6d28d9` | The main action, with `--primary-foreground` on it |
| `--link` | `#5b21b6` | `#c4b5fd` | Links |
| `--ring` | `#6d28d9` | `#a78bfa` | Focus |
| `--band` | `#4c1d95` | `#4c1d95` | The "Demo: no real payment" banner |
| `--success` | `#166534` | `#86efac` | A check that really passed, and nothing else |
| `--destructive` | `#b91c1c` | `#fca5a5` | A receipt that isn't valid, the log's warning, a failed read |

Purple means public, an action, focus or the brand. The one exception is the liquid name at the end. "No agreement" isn't an error, so it is ink, never red.

## 3. Typography Rules

- **Space Grotesk** (500 to 700): headings and amounts, tight (-.035em at the large sizes). Amounts use tabular figures.
- **Inter** (400 to 700): everything else.
- **Three sizes of text, and nothing between them:** headings and a verdict 48 to 96 px, one sentence of 20 to 24 px, and 16 px (code 14). The four lines of "What it can't hide" are the one exception, 26 to 42 px, because they are that screen's object. A test measures every text at five widths.
- **The system's monospace**: codes, keys, hashes and commands, 14 px.
- The amount in a drawing is as large as a heading, 56 to 96 px.
- The two fonts hold only the letters that the pages use. A new character means running `fonts/subset.py`; prefer words that need none.

## 4. Component Stylings

- **The instrument** (`.deal`, `arbiter/public/ui/deal.js`): a drawing with no card around it. Legs 10 px, feet 30 px rings with a 56 px touch area, pin 4 px. Positions are SVG attributes; the script never writes a style. The sliders lie unseen over the line, for keys and screen readers, each thumb exactly where its foot is; a foot shows the focus as a wide disc in `--ring`.
- **The hunt** (`#hunt`, the same file): the same line, a closed ring in the middle, and the band. The ring goes to its place on the line and opens only when the visitor opens it. All three buttons are there from the start, so none moves under a finger.
- **The band** (`.known`): solid `--mark` on the line, from one mark to another. It is always computed, never placed by eye.
- **The fine print** (`details`): the browser's own element, one per screen, closed. A verdict and its reason, a warning about the log or a key, "Settlement is simulated. No money moves here." and "The operator can see both limits." are never inside one.
- **Buttons**: 44 px high, filled for the one main action, outlined for the rest. Their words say what they do.
- **Copy** (`.copy`): answers in its own place, and its width never changes.
- **The answer to a check** (`.result`): a verdict as large as a heading, green with the seal for valid, red for not valid, ink for not checked. No frame. A sign and words say the same as the colour. The seal appears for valid only.
- **Tabs** (`.tabs`): an ink line under the chosen one. Without JavaScript the three parts stand under each other.
- **The liquid name** (`.name`, `arbiter/public/ui/name.js`): the only use of the name in capitals. Small squares, part-filled with purple. They part under a pointer in a lighter purple and spring back, a press sends a ring, a pull past the end stretches them. It draws only while it can be seen, never blocks scrolling, and is a still picture for less motion, plain letters without JavaScript.

## 5. Layout Principles

One column on one axis, at most 1120 px, centred; only the fine print, code and tables are aligned left. Each screen gets most of the window's height as a minimum, never as a fixed height, so a small phone cuts nothing off. Space separates, not coloured bands, cards, borders or stripes. The page scrolls as any page does: nothing is pinned, and nothing plays by scrolling. The headings alone tell the story: agree on a price and keep your limit sealed, try to find it, what it can't hide, check it, every step is chained, one call away.

## 6. Depth & Elevation

There is none: no shadow, no blur, no gradient, no glass. The header stays in view with a hairline under it. What matters is larger, not higher.

## 7. Do's and Don'ts

Do:

- take every price from the real rule (`mechanism.js`, a built copy of the arbiter's own);
- give each amount its currency;
- say what a deal reveals, what the bound doesn't cover, that settlement is simulated, and that the operator sees both limits;
- write "sealed from the buyer"; move a claim to the fine print rather than delete it, and take a word off the screen before you add one;
- keep each fact in the words that the tests hold.

Don't:

- write "nothing is revealed", "zero knowledge", "trustless" or "private";
- redraw, recolour or animate the mark, or use the instrument as a logo;
- show red for "No agreement", or green for anything but a check that passed;
- let anything in the hunt depend on where the sealed limit is, except through the band: not a pixel, not a word, not an attribute, not a frame;
- put an icon where a word was, or shrink a text to make it look like less;
- add a second endless movement, a parallax, a fade on scroll, a row of equal cards, or a small label above a heading;
- invent a receipt, a user, a logo or a number.

## 8. Responsive Behavior

- 320 px is the smallest width, with no sideways scroll. Long codes break inside their column.
- On a phone the header is one line, with no menu, and the banner alone stays in view. The price and both feet are on the first screen at 390 by 800.
- On a wide screen the whole instrument and its invitation are on the first screen at 1280 by 800.
- The drawing keeps its horizontal scale at every width and takes its height from the screen; strokes and feet stay the same size in pixels.
- Movement: a foot follows the finger with none added. A price step settles in about 0.2 s, the legs fall or rise in about 0.35 s, and the band narrows in about 0.25 s, all without a bounce. A key press, or a visitor who asked for less motion, gets the end state at once.

## 9. Agent Prompt Guide

> Change OpenArbiter's public page. Edit `arbiter/public/ui/page.html`, `page.js`, `deal.js` or `name.js`, and `design/pages/arbiter.css`, never the built `page.css` or `mechanism.js`. Use tokens, not colour values. Purple marks what is public, an action, focus or the brand; what is sealed is ink. No inline style or script, no HTML writes, no new address, no dependency. Then run `npm run design`, `npm test` and `node arbiter/scripts/worker-harness.mjs --port 8787 page`.

Before you call a change done: is the hunt the same for every sealed limit in the band? Can one more word go? Does it work with a finger, with keys alone, with less motion and without JavaScript? Is every honest sentence still there?
