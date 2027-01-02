# Submission drafts (P8.6 to P8.8, first pass)

Tier: **standard** (texts and one test). Request: owner, night of 29 Dec 2026. Nothing deployed, captured or sent.

- **What:** the [Devpost text](../../submission/devpost.md), the [video script](../../submission/video-script.md), the [screenshot plan](../../submission/screenshots.md) and the README's "Try it in two minutes".
- **Sources:** this repository, production's public addresses (read only), and the challenge's repository at `4caf5d0`. Devpost's own pages refuse automated reading, so its rules are unverified and marked.
- **Test:** `sites/oja/tests/judge-guide.test.mjs` holds the texts to the code: the example bids get those offers for every lowest price that production's seed could have drawn, and the dialogs, buttons, model, addresses and links are the real ones. [Red](red.txt), [green](green.txt). Four deliberate mistakes in the texts were each caught.
- **Tried for real:** the README's receipt commands, from a fresh clone of GitHub: `VALID`, and `NOT VALID` after one digit was changed.
- **Not tried on production:** the README's steps 1 to 3 as written. The pages they describe have been live there since 29 Dec 2026. A deal by hand was made there, with garri and not the README's rice (L8).
- **Stock:** one seller of rice had 8 bags left, and a few purchases would have left the examples with one offer instead of two. Since 29 Dec every listing on production is at 200 ([record](../restock/results.md)). Look again before judging starts; adding stock there needs the owner's approval.

## Owner's decisions, 29 Dec 2026

- **Pitch:** the accurate one: four currencies including USDC, demonstrated in a demo Lagos market. The market lists NGN, USD and USDC; euros are in the service and its tests only.
- **Pricing:** a fee for each signed receipt of $0.05, $0.50 or $5.00 by deal size, the first 1,000 each month free, and never more because of a higher price. The bands are in US dollars, and the size is list price × quantity when the bid is made, because a band set by the agreed price would earn more from a higher one. Other currencies are measured with a daily snapshot of one source; the owner set the rules, and the source (the Central Bank of Nigeria) was chosen while writing. All of it is in "Business: after submission" in [`docs/production-plan.md`](../../production-plan.md), a new section.
- **Otari:** a placeholder, until the owner has tried it with a real account after the production run.
- **Stock on production:** a separate list after the run, for the owner's approval ([done on 29 Dec](../restock/results.md)). `seed.mjs` can't do it: it keeps the stock of a listing that exists, and `--expect-unchanged` reports a change only after writing it.

## The marks after the production run, 30 Dec 2026

Request: owner, 30 Dec: fill them "from the recorded production evidence only", and mark the rest `[UNVERIFIED]`. Outputs named L, K and G are in `~/oa-evidence/`; their records are linked.

| In the Devpost text | From |
| --- | --- |
| The new design is live | steps G4 to G17 ([record](../design-overhaul/production-results.md)); Oja's version since then, L3 to L6 ([record](../receipt-focus/results.md)) |
| Versions behind it | Oja `66542367` from commit `8a5ba84`; the storefront `8f391c44` and OpenArbiter `67af4037` from `fc8ad6b` |
| Conformance | L9: GitHub run 52638770355 for Oja, `check_site.mjs` from here for the storefront. Both skipped the request to a real model |
| The shop asks Oja, three browsers | L9, `cross_site_check.py`: 0 of 31 requests to Oja with the key in each browser |
| The deal by keyboard | L8: receipt `rct_-9veHsIx_WD1Twxx`, in Chromium, by a script and not a person |
| Seven receipts, the log | L10 |
| Load times | L9: GitHub run 52638762925 |
| 13 of 13 on staging with today's version | K10: GitHub run 52635315723 |
| About 720 tests | GitHub run 52643366358 on `main` at `9c5cc24`: 723 of 723 |

**Marked `[UNVERIFIED]`, because nothing is recorded:** a real model on production; a sign-in with a real account; the 13 safety checks on production with today's version; the screenshots.

**Links** ([output](links.txt)): each link of the texts and the README was opened once, GET only. All answer except three: a local development address in the README, and the two files in `docs/submission/`, which are on `main` only after this is merged. The same goes for the plan's section "Business: after submission", whose page opens but doesn't have that section yet.

## Earlier work, checked 29 Dec 2026

- **Before 23 Nov 2026 `main` has one commit:** `a8f7cca`, 21 July 2026, "Initial away-bot": a Discord bot in Python, seven files, 466 lines.
- **`f9f4afa`, 23 Nov 2026, 12:09 (UTC+1),** deletes all seven. None is on `main` at `fc8ad6b`. `README.md` and `.gitignore` have the same names and new contents; no file on `main` has the content of an old one.
- **`7a81755`, 23 Nov 2026, 12:53 (UTC+1),** is the first OpenArbiter commit: 78 files, 13,442 lines, of which 8,017 are the runtime (35 files, byte for byte upstream's at `c178171`) and 2,079 the package lock. `site.js` and `assistant.css` were mostly upstream's example lines, and `bridge/action-bridge.html` was identical. 77 of the 78 paths are still on `main`; the other, `arbiter/schema.sql`, became the migrations.
- **From the owner, not from git:** the first version was written on 23 Nov 2026, with AI assistance, and the challenge opened on 12 Nov. Git agrees as far as it goes: the import names an upstream commit of 23 Nov 2026, 01:53 UTC, so it was finished after that. The opening date isn't checked, because Devpost refuses automated reading.

## The rate source, checked 29 Dec 2026

- **The CBN's own table** (`/api/GetAllExchangeRates`, which its rates page loads): 144 days of rates from 3 June to 24 Dec 2026, both USD and EUR. Between two dates there are 3 days over a normal weekend and once 4. The newest on 29 Dec was 24 Dec. The biggest move between two dates was 1.5% for the dollar and 1.8% for the euro.
- **Moves over 10%:** three for the naira since 28 March 2024, all in April and May 2024, in Frankfurter's copy of the CBN's rates. Those days weren't compared with the CBN itself.
- **Frankfurter** (a free service that republishes the CBN's rates) isn't the source: its copy lacks 10 days of December 2026 that the CBN has. On the 125 days that both have since June, the dollar's rate is the same.
- **The European Central Bank's** daily file lists 29 currencies, without the naira.

## By the four criteria, 30 Dec 2026 (night)

Request: owner: the Devpost text follows Technological Implementation, Design, Potential Impact and Quality of the Idea, with evidence and links for each and a list of what is still missing; the video is the owner explaining in their own voice, with no AI narration.

- **Moved, not invented:** the facts are the ones of the version before, sorted under the criteria. The section "How it was tested" is now the evidence tables. New sentences: what a judge can see before deciding (from the pages' own dialogs and cards), what others can take from the project, and why the fee doesn't grow with the price (from the owner's pricing rules).
- **Not known:** the official wording and weight of the criteria, because Devpost refuses automated reading. The names are the owner's.
- **Other entries:** the community list and its open requests on 30 Dec hold at least three with an arbiter or sealed bids. So the text claims neither "first" nor "only".
- **Kept out of the text:** anything that needs the next production run. OpenArbiter's new page is one marked sentence.
- **Video:** the script is in the first person, names the criterion that each shot serves, and forbids AI narration.

## Brought up to date with `main`, 1 Jan 2027

Request: owner, 1 Jan 2027 ("Update the drafts"). `main` at `50dc84a` merged in, without conflicts (#89 to #95). Texts only; nothing deployed, captured or sent.

- **Deadline and requirements:** the challenge's overview page, read once through a fetch service on 1 Jan 2027, says 11 Jan 2027 at 8:00 am PST (16:00 UTC, 17:00 in Lagos). Its list agrees with the text: the site's address, a description, a video under two minutes on YouTube with the entrant explaining it and not AI-generated, one or more screenshots, and the Otari email and feedback for Otari users. The full rules and the form weren't read, so `[CHECK]` stays on what depends on them.
- **OpenArbiter's page (#91):** the marked sentence now describes the page as ADR 0008 does (a deal to work, the hunt for a sealed limit, the receipt check). Still `[UNVERIFIED]`: it is on staging since 30 Dec 2026, and production waits for the owner's approval of the [combined production list](../combined-rollout/production-commands.md).
- **Caps (#89):** a new marked line under Limits: 10 units a bid, 5 negotiations per item per address a day on production, once the same run has deployed them.
- **Not changed:** the evidence tables and their dates; they are brought up to date after the production run.

## Production caught up, 2 Jan 2027

Request: owner, 2 Jan 2027 ("Update the drafts"). `main` at `31a19db` merged in, without conflicts (#96). Texts only; nothing deployed, captured or sent.

- **OpenArbiter's page:** no longer marked. The red-team production list expected its folder `/ui/v/0da3fca65b61d81f/` "as now" on production and found the page byte for byte the same after each step, on 1 Jan 2027 ([results](../red-team/production-results.md)). That folder is the combined build's, first deployed to staging on 30 Dec. The combined rollout's own production list still says that nothing there has run; the production side of that rollout isn't recorded in this repository.
- **Caps:** no longer marked. Production's arbiter answered `GET /` on 2 Jan 2027 with `negotiations_per_item_per_day: 5` and `max_quantity_per_negotiation: 10` (read once through a fetch service).
- **"Still missing":** the row for the production run is gone, and "after the production run" is dropped from the rows for the real-model run and the screenshots.
