# OpenArbiter brand

The mark comes from the owner's hand sketch (25 Dec 2026). A seal for sealed bids. Inside it, two sides rise to meet at one apex, the fair midpoint, with the arbiter's pin standing between the two parties.

Design canvas: https://claude.ai/artifact/RUxmWBru1wxkLXVUGxSfj7

## Files

| File | Use |
| --- | --- |
| `openarbiter-seal.svg` | Primary mark (direction A): purple seal, white apex. Light backgrounds |
| `openarbiter-seal-dark.svg` | Dark backgrounds (direction C): white seal, purple apex |
| `openarbiter-apex.svg` | Monogram without the seal (direction B), for tight or one-colour spaces. Light backgrounds: its strokes are black |
| `openarbiter-apex-dark.svg` | The same monogram for dark backgrounds: white strokes, purple pin and dots |
| `favicon.svg` | 16 to 32 px: plain disc, apex only (pin and dots drop out at small sizes) |

## Colours

| Token | Hex | Note |
| --- | --- | --- |
| Purple (primary) | `#6D28D9` | about 7:1 on white |
| Purple (hover, links) | `#5B21B6` | |
| Purple (deep) | `#4C1D95` | |
| Black | `#0A0A0A` | |
| White | `#FFFFFF` | |

Dark mode needs lighter purples for text and outlines, because `#6D28D9` on black is only 2.8:1:

| Token | Hex | On black `#0A0A0A` | On a dark card `#18181B` |
| --- | --- | --- | --- |
| Purple (dark mode, links) | `#C4B5FD` | 10.7:1 | 9.6:1 |
| Purple (dark mode, focus) | `#A78BFA` | 7.3:1 | 6.5:1 |

WCAG AA asks for 4.5:1 for text and 3:1 for focus outlines. Don't use these two on white (1.9:1 and 2.7:1). Buttons stay `#6D28D9` with white text in both modes (7.1:1).

Purple belongs to OpenArbiter. Sites that use the arbiter have their own colours and show the purple seal in a "Prices by OpenArbiter" badge.

## Type

Headings and wordmark: Space Grotesk 600 to 700, letter-spacing -0.02em. Body: Inter. The wordmark is "OpenArbiter", one word, capital O and A.

## Rules

- Keep clear space around the mark of at least a quarter of its width.
- Don't recolour the mark outside these colours, stretch it, add shadows or gradients, or put it on busy photos.
- The footer's large liquid name is written OPENARBITER; everywhere else it is OpenArbiter.
- Use `favicon.svg` below 48 px; the full seal from 48 px up.
- The files are plain SVG with no scripts, styles or fonts, so they work under the sites' strict CSP.
