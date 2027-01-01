# The arbiter's page, around the deal instrument

**Asked (owner, 30 Dec 2026):** redesign the arbiter's public page so that a visitor moves a sealed limit and feels that the price doesn't move. Page only: no change to the API, the price rule, the policy, Oja or the storefront. No deploy, no push. **Tier:** standard (page UI). **Branch:** `deal-instrument`, from `main` at `8a5ba84`.

## What is true (before any change)

- `npm test`: 709 of 709. `npm run design -- --check`: clean. Page check: 22 of 22 cases in Chromium, Firefox and WebKit. A first visit is 61.9 of 80 KB ([evidence](evidence/)).
- On a 390 px phone the drawing starts below the first screen, the menu takes two lines, and the bound is explained with a second kind of drawing.
- `scripts/hashed.mjs` lists the page's files by name for a deploy. A new script must be added there, or a built page would ask for a file that isn't published.
- `page.test.mjs` allows no `authorization`, `offer_id` or `mandate_id` anywhere on the page. So "Use it" can show asking for a price, but not the two binding HTTP steps. That fits the page: those need a person's yes, and the quickstart has them.

**A leak in the starting code.** When the limits don't meet, it lays both legs down to the point halfway between them. In the buyer's view the buyer's leg is still drawn, so its end, and the words "No agreement" above it, would show the seller's hidden limit (`2 × end − buyer's limit`). In that view everything now comes down onto the buyer's own foot. A test compares the picture for every hidden limit in the band.

## Layout

```text
390 px                               1280 px (one column, 1056 px of content)
[ Demo: no real payment          ]   [ Demo: no real payment                              ]
(A) OpenArbiter                      (A) OpenArbiter     Reveals  Check  Keys and log  Use it
Two agents agree on a                Two agents agree on a price
price without showing                without showing their limits.
their limits.                        one sentence · Settlement is simulated.
one sentence, note
        ₦83,200                                        ₦83,200
           /\                                            /|\
          / | \                                        /  |  \
--o---+--+--|--+--o--+               --+--+--+--+--o--+--|--+--o--+--+--+--   one mark = ₦1,600
Seller's lowest ₦80,000              Seller's lowest ₦80,000
----O------------------              ------------O--------------------        thumb under its foot
Buyer's highest ₦86,400              Buyer's highest ₦86,400
--------------O--------              -----------------------O---------
You moved … The price stayed …       You moved … The price stayed …    [ See what the buyer sees ]
[ See what the buyer sees ]
```

Below it, on the same line and with the same band: **2** the bound as the heading and largest text, then one deal and many deals drawn one above the other. **3** what the bound doesn't cover, four statements in text of full size, two by two. **4** one field for a receipt. **5** keys and log, the log as marks on that line. **6** use it: three tabs, then the facts for programs. **7** the liquid name.

**The thread is the price line.** It is the instrument, the explanation and the log. That is what a competitor can't take by swapping the words: another product has no grid, no band and nothing that stays still.

## What moves, and why

| When the person | the | moves from | to | because | leaving visible |
| --- | --- | --- | --- | --- | --- |
| drags a foot inside its step | foot and its leg | where it was | under the finger, 1:1 | it is their hand | the price, the pin and the other leg, all still |
| crosses a step | meeting point and pin | one mark | the next possible price, 0.22 s | the rule now gives another price | both feet; the digits change at once |
| asks for the buyer's view | seller's foot and leg | drawn | gone at once (the band fades in, 180 ms) | the buyer never had them | the price, the buyer's leg, the band where the limit could be |
| moves the hidden limit in the band | slider's thumb | where it was | under the finger | it is their hand | the whole picture, unchanged: the proof |
| pushes the limits past each other | meeting point | its height | flat on the line, 0.34 s | nothing holds it up | both feet and "No agreement", in plain ink |
| uses the keyboard, or asked for less motion | everything | before | after, at once | a key press isn't a drag | the same as above |

**Swap test:** with an auction's or a loan calculator's words in it, the instrument would be wrong, because their result follows every movement.

## The plan, criticised

1. *Two sliders and a drawing is a calculator.* The answer that doesn't change is what makes it another thing, so the sentence that says so is set large, right under the controls, and not as a caption.
2. *A purple section in the middle weakens "purple is what is public".* The deep band goes. Purple is then the pin, the band, the newest entry of the log, actions and focus, until the name at the end.
3. *An eyebrow over the big statement.* The statement itself becomes the section's heading.
4. *A menu button on a phone opens four links to one page.* No menu there: the two actions under the instrument go to the same places.
5. *A one-off script to draw the legs would make the page flash.* They rise once by CSS, before the script runs.
6. *A uniform drawing is 133 px high on a phone.* The line keeps its horizontal scale (the sliders depend on it) and its height is set apart, with strokes and feet in screen pixels.

## Tests

| Requirement | Evidence |
| --- | --- |
| One price rule | `ui/mechanism.js` is built by `scripts/page-mechanism.mjs`; a test rebuilds and compares |
| The band is exact | `deal.test.mjs`: `learned()` against `resolve()`, inside gives the same outcome, outside another; one or two steps wide |
| The picture gives nothing away | the drawing's functions with every hidden limit in the band; `page_check.py` compares the pictures themselves |
| The opening drawing is right without JavaScript | `page.test.mjs`, each mark found by its amount; `page_check.py` with JavaScript off |
| Thumbs under feet, 1:1, keyboard, reduced motion, 320 px | `page_check.py` in three browsers, each with a control that breaks it |
| Nothing leaves the page | the network and sink checks also on `deal.js`, which may hold no `fetch` at all |

**Changed on purpose:** the list of published files (and `check-headers.mjs`, `hashed.mjs`), the sink and network checks (now on more files), the drawing's price test, and `page_check.py`.

**Undo:** revert the branch. No data, address, policy or price changes.

# Second round (30 Dec 2026): less text, more action

The owner's brief replaces the matching parts above: at most 150 visible words, one idea per screen, a hunt for the sealed limit in place of the switch to the buyer's view, three sizes of text, and a name made of squares. Everything else stands: the policy, 80 KB and 8 KB, the claims, no change to `arbiter/src/`, `verify.js` or `sites/`.

| Requirement | How | Evidence |
| --- | --- | --- |
| 150 words, exact claims kept | one closed `<details>` per screen | `page.test.mjs` counts the file; `page_check.py` counts what shows, also after deals and with a receipt |
| Some sentences are never folded | outside every `<details>` | both, and each warning is provoked |
| The hunt: one step, no further, never wrong | `another()` calls `resolve()` for quantity 1, 2, 3…, with the owner's budgets | `deal.test.mjs`: 177 limits, 200 deals each |
| The picture must not leak | the limit is in one closure and reaches the page only through the band | `page_check.py`: the whole document for all 177 limits, every frame, the pixels, what a screen reader is told; four breakages |
| The name | the owner's script | parts and returns, sleeps, still picture, swipe scrolls; seven breakages |

**Facts checked against the brief's wording.** The heading "Agree on a price. Keep your limit sealed." has eight words, one more than the brief's own limit; it is the owner's wording and stays. "Reading and dealing need no account" is what the quickstart says of reading and negotiating. The budgets do what the brief says of them.

**Choices the brief leaves open.** The first screen's switch, band and long sentence are gone, because the hunt shows the same thing. Its sliders lie unseen over the line, so the drawing is the one object. The hunt's three buttons are there from the start: if two of them came later, the first would slide away under the finger. The range under the band ("above ₦78,400, at most ₦80,000") is there because nobody can read an amount off the line.

**Undo:** revert this round's commits; the first round stands by itself.
