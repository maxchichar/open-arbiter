# Palettes for Oja and the Tundolari storefront: for the owner's approval

**Status:** proposed 25 Dec 2026. Neither site is built with these until the owner says yes. Purple is OpenArbiter's alone (owner, 25 Dec), so each site gets its own colours and type. All three share one token structure and the same components.

![The three palettes, light and dark](pictures/palettes.webp)

| | OpenArbiter | Oja | Tundolari Foodstuff |
| --- | --- | --- | --- |
| Feels | Exact, calm, open | A busy, friendly market | A shop that knows its produce |
| Colours | Purple, black, white | Terracotta on cream, gold marks | Deep green on pale leaf, earth-brown marks |
| Headings | Space Grotesk 600 to 700 | Bricolage Grotesque 700 | Fraunces 600 |
| Body | Inter | Inter | Work Sans |
| Two font files | 49 KB | 51 KB | 46 KB |
| Lowest text contrast, light / dark | 5.9 / 5.7 | 5.7 / 4.9 | 5.9 / 5.2 |

Every font has the ₦ sign and is under the SIL Open Font License. A letter that a heading font lacks, such as ṣ in Bricolage Grotesque, comes from the body font. All 51 pairs for each site and mode pass WCAG AA ([Oja](evidence/contrast-oja.txt), [Tundolari](evidence/contrast-tundolari.txt); values in [`tokens-oja.json`](tokens-oja.json) and [`tokens-tundolari.json`](tokens-tundolari.json)).

## Oja

It keeps today's cream page and terracotta `#9A3412`. What changes: errors move to a crimson, because today's red is too close to terracotta; field edges get dark enough to see (3:1); and it gains a dark mode in warm browns.

![Oja today and proposed](pictures/palette-oja.webp)
![Oja in use: an accepted offer, the confirm box, a phone](pictures/palette-oja-detail.webp)

## Tundolari Foodstuff

It keeps its green, deeper, with earth brown for rules and marks. A serif heading font sets it apart from Oja at a glance.

![Storefront today and proposed](pictures/palette-tundolari.webp)
![Storefront on a phone](pictures/palette-tundolari-phone.webp)

## The "Prices by OpenArbiter" badge

- The full seal at 48 px, the smallest size `brand/README.md` allows for it.
- It keeps a white background in dark mode, so the seal is always purple.
- It links to the arbiter's public page of the same environment. The builds fill in the address, as they do for the arbiter's and Oja's addresses today.
- The storefront still reads nothing from the arbiter. This is an ordinary link, so no `connect-src` changes.

## To decide

1. Oja's palette and type.
2. Tundolari's palette and type.
3. The badge: white background in both modes (shown), or the brand's white seal (`openarbiter-seal-dark.svg`) in dark mode.
