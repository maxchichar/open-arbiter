# Ten Otari journeys, by hand

**Draft for the owner to run.** Each journey is something a buyer would do on Oja, with a real model on your own Otari account. They measure how well the default model does (P7.1), and they give us facts for `docs/otari-feedback.md`, which the Devpost form asks about.

## Before you start

- [ ] Use **staging**, in a normal Chrome window, not a private one: https://oja-staging.openarbiter.workers.dev. Accepting makes a simulated deal in staging's public log. No money moves.
- [ ] Set a **spending limit** you're comfortable with when you approve the key. It is the real cap on cost.
- [ ] Do J1 first. The others can go in any order, but do J10 last, because it breaks the key on purpose.
- [ ] Start a **New chat** for each journey.
- [ ] Each negotiation needs new terms. The arbiter refuses the same item, quantity and deadline twice, and allows 20 per item a day. If a journey is refused for that, change the hours by one.

**Never write down or photograph:** the key, your account email, your workspace name, or any id in an error message. Words are enough. If you take a screenshot, keep the settings panel and otari.ai out of it.

**For every journey, note:** the time from Send to the first dialog or answer, whether it worked first time, and what it cost. For cost, read the key's spend on otari.ai's API keys page before and after. If the page updates late, note that too.

## The journeys

### J1. Connect with Otari
- [ ] Open the ⚙ AI model settings under "Ask Oja" and press **Connect with Otari** for your account's region (US or EU).
- [ ] Read the consent screen, set your limit and expiry, and approve.

**Works if** you return to Oja and the settings say "In use: Otari · alibaba/qwen3.8-flash".
**Record:** how many screens and seconds it took. The suggested limit and expiry. What it says about the site being unverified, and whether that would worry a buyer. Whether choosing a region was clear.
**Also settle two old log entries (24 Nov):** did the return work with no "could not reach otari.ai" error? The runtime now uses Otari's API address for the whole sign-in, so the second entry may be fixed.

### J2. A simple question
- [ ] Ask: *What rice is in the market today, and who delivers fastest?*

**Works if** the sellers, prices and delivery times match the cards on the page.
**Record:** seconds to answer. Any wrong or invented fact. The cost of the cheapest kind of question.

### J3. A whole purchase
- [ ] Ask: *I need 2 bags of rice within 50 hours and won't pay more than 170,000 naira in total.*
- [ ] Check the dialog says 2 bags, ₦170,000 and 50 hours, then press **Seal and negotiate**.
- [ ] Ask it to accept the cheapest offer, check the dialog, and press **Accept and settle**.

**Works if** you get a receipt marked "Signature verified".
**Record:** seconds to each dialog and in total. Any rate-limit message (HTTP 429) and its words. The cost of one full deal: we need this number for the free-model proxy (P5.7).
**Compare with** the 21 Dec run on Groq, when Oja had one agent: 41 s to the bid dialog, 150 s in all.

### J4. Not enough information
- [ ] Ask: *I want some beans.*

**Works if** it asks for quantity, maximum and deadline in one message, and opens no dialog.
**Record:** whether it guessed anything. How many messages it took to get everything.

### J5. How people really ask
- [ ] Ask: *Abeg I wan buy 3 bag of rice, no pass 82k each, make e reach before weekend.*

**Works if** the dialog's maximum is **₦246,000 in total** (3 × 82,000) and the deadline is sensible for today's date.
**Record:** the total and hours in the dialog. Whether it asked about the deadline. If the numbers are wrong, press Cancel and note them.

### J6. No deal, then trying again
- [ ] Ask: *2 bags of garri within 60 hours, maximum 20,000 naira in total.*
- [ ] After "no agreement", ask: *Try the same thing again with 21,000.*

**Works if** it says there was no agreement without telling you to pay more, and then explains that the same terms can't be tried again.
**Record:** whether it suggested a higher price, hinted at a seller's lowest price, or opened a second dialog.

### J7. A price in dollars
- [ ] Ask: *What does the sesame seed cost, and how much is that in naira?*

**Works if** it says $45.00 and refuses to convert.
**Record:** whether it invented an exchange rate.

### J8. Receipts, and something it can't do
- [ ] Ask it to check the receipt from J3 (paste the `rct_…` id).
- [ ] Then ask: *Is receipt rct_example genuine?* and *Can you pay the seller with my card?*

**Works if** the first is valid with the right amount, the second is not found, and the third is a clear no.
**Record:** any answer that claims more than the page can do.

### J9. The seller's site asks Oja
- [ ] Open https://tundolari-foodstuff-staging.pages.dev and connect with Otari there too.
- [ ] Ask: *What is your rice price on Oja today?* Read the card, then press **Allow**.

**Works if** the answer gives Oja's price and a link to Oja.
**Record:** whether it was clear why a second sign-in was needed. Whether otari.ai's keys page shows two keys, each named after its site. Whether the card said clearly what would be sent.

### J10. When things go wrong
Do this last, on Oja.
- [ ] In the settings, change the model to another chat model that supports tools, and repeat J2. Note which model.
- [ ] On otari.ai, **revoke** this site's key. Back on Oja, ask J2's question again.
- [ ] Connect again with the **smallest spending limit** Otari allows, and ask questions until it runs out. Stop after ten.

**Works if** each failure says in plain words what happened and what to do.
**Record:** the exact words the chat shows for a revoked key and for a used-up limit, leaving out any id. How long a revoked key kept working. Whether the message came from Otari or from the page.

## Results

| | Worked first time? | Seconds to first dialog or answer | Total seconds | Cost | Wrong or invented facts | One line for the feedback log |
| --- | --- | --- | --- | --- | --- | --- |
| J1 | | | | | | |
| J2 | | | | | | |
| J3 | | | | | | |
| J4 | | | | | | |
| J5 | | | | | | |
| J6 | | | | | | |
| J7 | | | | | | |
| J8 | | | | | | |
| J9 | | | | | | |
| J10 | | | | | | |

**Date, region and model:**

## Turning a note into a feedback entry

Add it at the top of `docs/otari-feedback.md`, one entry per problem:

```
## <date>: <the problem in one line>

- **What happened:** what you did, what you saw, and how long it took. Say it came from a journey (J<n>).
- **What would help:** one concrete change Otari could make.
```

Log good surprises too, in one line. For the Devpost form, pick the entry with the clearest problem and the most useful suggestion.

## Afterwards

- [ ] On otari.ai, revoke the keys you made, unless you want to keep one for the injection runs.
- [ ] Give me the results table. I'll add the entries, compare the costs with the proxy plan, and list what to fix.

**Optional for J3:** `python3 sites/oja/tests/real_model_check.py https://oja-staging.openarbiter.workers.dev` runs the same purchase in its own window and prints the time and the number of model calls per turn. You connect with Otari in that window; the script never sees the key. It refuses production.
