# OpenArbiter's public page: DESIGN.md

For a person or an agent who changes this page. The values come from [`themes/arbiter.css`](themes/arbiter.css), and the mark's rules from [`brand/README.md`](../brand/README.md); `npm test` compares the values below with both. Oja and the storefront have their own themes, and this file doesn't describe them.

## 1. Visual Theme & Atmosphere

A measuring instrument on a plain page. One drawing carries the product: two sealed limits stand on a price line, two legs meet above it, and one price is the result. The visitor moves a limit and the price stays still. That stillness is the point, so everything around it is quiet: white or near-black ground, thick ink, a lot of empty space.

The price line is the thread. It is the instrument, the explanation of what a deal reveals, and the log.

## 2. Color Palette & Roles

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--background` | `#ffffff` | `#0a0a0a` | The page |
| `--surface` | `#fafafa` | `#111113` | Code |
| `--sunken` | `#f4f4f5` | `#1f1f23` | Pressed and hovered quiet controls; the empty part of the liquid name |
| `--foreground` | `#0a0a0a` | `#fafafa` | Text, and **whatever is sealed**: feet, legs, slider thumbs |
| `--muted-foreground` | `#525252` | `#a8a8b0` | Secondary text |
| `--border` | `#e4e4e7` | `#2c2c31` | Hairlines that carry no meaning |
| `--input` | `#8a8a8f` | `#75757d` | Lines that carry meaning: fields, the price line and its marks |
| `--mark` | `#6d28d9` | `#a78bfa` | **What has been made public**: the pin, the band, the log's newest entry |
| `--primary` | `#6d28d9` | `#6d28d9` | The main action, with `--primary-foreground` on it |
| `--link` | `#5b21b6` | `#c4b5fd` | Links |
| `--ring` | `#6d28d9` | `#a78bfa` | Focus |
| `--band` | `#4c1d95` | `#4c1d95` | The "Demo: no real payment" banner |
| `--success` | `#166534` | `#86efac` | A check that really passed, and nothing else |
| `--destructive` | `#b91c1c` | `#fca5a5` | A receipt that isn't valid, the log's warning, a failed read |

Purple means public, an action, focus or the brand. The one exception is the liquid name at the end. "No agreement" isn't an error, so it is ink, never red.

## 3. Typography Rules

- **Space Grotesk** (500 to 700, letter-spacing -.02em): headings, amounts, the sentence that says what just happened. Amounts use tabular figures.
- **Inter** (400 to 700): everything else, 16 px, and 18 px for a lead and for statements that must weigh the same.
- **The system's monospace**: codes, keys, hashes and commands, 14 px.
- The price is the largest thing on the page: 56 to 88 px. Next come the headline and the bound, 30 to 52 px. No other heading is above 36 px.
- The two fonts hold only the letters that the pages use. A new character means running `fonts/subset.py`; prefer words that need none.

## 4. Component Stylings

- **The instrument** (`.deal`, `arbiter/public/ui/deal.js`): a drawing with no card around it. Legs 10 px, feet 30 px rings with a 56 px touch area, pin 4 px. Positions are SVG attributes; the script never writes a style. Each slider's thumb stands exactly under its foot.
- **The band** (`.known`): solid `--mark` on the line, from one mark to another. It is always computed, never placed by eye.
- **Buttons**: 44 px high, filled for the one main action, outlined for the rest. Their words say what they do.
- **Copy** (`.copy`): answers in its own place, and its width never changes.
- **The answer to a check** (`.result`): green and solid with the seal for valid, red and solid for not valid, dashed and grey for not checked. A sign and words say the same as the colour. The seal appears for valid only.
- **Tabs** (`.tabs`): an ink line under the chosen one. Without JavaScript the three parts stand under each other.
- **The liquid name** (`.flow`): the only use of the name in capitals. Flat colour, three waves, each moving by exactly one wavelength.

## 5. Layout Principles

One column, at most 1120 px, aligned left. Sections are separated by space (64 px above and below on a phone, 80 px on a wide screen) and by the size of their headings, not by coloured bands or cards. A box is drawn only where something is entered or returned. The order is the line of thought: try it, see its limits, check it, use it, and the name.

## 6. Depth & Elevation

There is none: no shadow, no blur, no gradient, no glass. The header stays in view with a hairline under it. What matters is larger, not higher.

## 7. Do's and Don'ts

Do:

- take every price from the real rule (`mechanism.js`, a built copy of the arbiter's own);
- give each amount its currency;
- say what a deal reveals, what the bound doesn't cover, that settlement is simulated, and that the operator sees both limits;
- keep each fact in the words that the tests hold.

Don't:

- write "nothing is revealed", "zero knowledge", "trustless" or "private";
- redraw, recolour or animate the mark, or use the instrument as a logo;
- show red for "No agreement", or green for anything but a check that passed;
- let anything in the buyer's view depend on where the hidden limit is: not a pixel, not a word, not an attribute;
- add a second endless movement, a parallax, a fade on scroll, a row of equal cards, or a small label above a heading;
- invent a receipt, a user, a logo or a number.

## 8. Responsive Behavior

- 320 px is the smallest width, with no sideways scroll. Long codes break inside their column.
- On a phone the header is one line, with no menu, and the banner alone stays in view. The price, both feet and both sliders are on the first screen at 390 by 800.
- On a wide screen the whole instrument and its invitation are on the first screen at 1280 by 800.
- The drawing keeps its horizontal scale at every width and takes its height from the screen; strokes and feet stay the same size in pixels.
- Movement: a foot follows the finger with none added. A price step settles in about 0.2 s, the legs fall or rise in about 0.35 s, and the band fades in 180 ms, all without a bounce. A key press, or a visitor who asked for less motion, gets the end state at once.

## 9. Agent Prompt Guide

> Change OpenArbiter's public page. Edit `arbiter/public/ui/page.html`, `page.js` or `deal.js`, and `design/pages/arbiter.css`, never the built `page.css` or `mechanism.js`. Use tokens, not colour values. Purple marks what is public, an action, focus or the brand; what is sealed is ink. No inline style or script, no HTML writes, no new address, no dependency. Then run `npm run design`, `npm test` and `node arbiter/scripts/worker-harness.mjs --port 8787 page`.

Before you call a change done: does the picture in the buyer's view stay the same for every hidden limit in the band? Does it work with a finger, with keys alone, with less motion and without JavaScript? Is every honest sentence still there?
