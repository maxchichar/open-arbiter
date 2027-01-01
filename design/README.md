# Design system

One set of tokens and component styles for the arbiter's page, Oja and the Tundolari storefront. Each has its own theme; purple is OpenArbiter's alone. Why it is built this way: [`docs/rpi/design-overhaul/plan.md`](../docs/rpi/design-overhaul/plan.md). The mark and its rules: [`brand/README.md`](../brand/README.md).

| Path | What it holds |
| --- | --- |
| `themes/<name>.css` | A theme's two fonts and the light and dark value of every token |
| `DESIGN.md` | The arbiter's page described for a person or an agent who changes it |
| `theme.css` | The token structure: names, radii and font roles |
| `components.css` | Shared styles: page frame, banner, buttons, fields, cards, tables, badges |
| `pages/<name>.css` | One page's own styles; `site.css` is shared by the two sites |
| `chat.css` | The chat panel and the confirm boxes; built into each site as `assistant.css` |
| `fonts/` | The font files, their licences, where they come from (`sources.json`) and the script that cuts them |
| `tokens.mjs` | The token list and the colour pairs that must be readable |
| `build.mjs` | Builds each page's stylesheet and copies its fonts and brand files |

```shell
npm run design              # after a change here, or to a page's class names
npm run design -- --check   # changes nothing; names each file that is out of date
```

The built files are committed, so the pages stay plain static files. `npm test` checks that they match these sources, that every text pair has 4.5:1 contrast and every edge 3:1 in light and dark, that the fonts have ₦ and the letters of Yoruba and Igbo names, and the size limits (fonts 52 KB, CSS 8 KB, compressed).

Rules:

- Use a token, never a colour value, in `components.css` and `pages/`.
- Nothing may need a wider Content-Security-Policy: no inline style or script, nothing loaded from another address.
- Movement goes inside `@media (prefers-reduced-motion: no-preference)`.
- `sites/*/runtime/` is never edited. The chat panel is restyled in `chat.css`, outside cascade layers.

## Licences

- **Inter**, **Space Grotesk**, **Bricolage Grotesque**, **Fraunces** and **Work Sans**: SIL Open Font License 1.1, in `fonts/`. The files are cut down from the originals named in `sources.json`.
- **The agentify skill's `assistant.css`** (Apache 2.0) is where `chat.css` started; it is changed.
- **NumberFlow** 0.6.2 and **esm-env** 1.2.2: MIT. Built into `sites/oja/js/number-flow.js` by `scripts/number-flow.mjs`, with both licences in the file.
- **Tailwind CSS** 4.3.5: MIT. Used only to build; its notice stays at the top of each built stylesheet.
- **shadcn/ui**: the token names and the button, card, field, badge and table styles are adapted from it.

> MIT License. Copyright (c) 2023 shadcn
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
