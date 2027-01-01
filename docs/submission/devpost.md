# Devpost text (draft, 30 Dec 2026; brought up to date with `main` on 1 Jan 2027)

For the owner to review, then paste into the form. It follows the four judging criteria that you named on 30 Dec: Technological Implementation, Design, Potential Impact, Quality of the Idea. Facts come from this repository. **Don't paste the last two sections;** they are your list of what is still missing.

- **[OWNER TO FILL]**: only you can answer.
- **[UNVERIFIED]**: no recorded evidence yet. Check it, or take the sentence out, before you submit.
- **[CHECK]**: not verified. The challenge's overview page was read once on 1 Jan 2027, through a fetch service: its deadline and its list of what to submit agree with this text. The full rules and the form itself weren't read. Read them once more before you submit.

**Deadline: 11 Jan 2027, 16:00 UTC (17:00 in Lagos), from the overview page on 1 Jan 2027.**

## Name and tagline

**OpenArbiter and Oja**

> A neutral, verifiable price-agreement service for AI agents and online marketplaces. Four currencies, including USDC, demonstrated in a demo Lagos market.

## The problem

When two AI agents haggle, the first one to show its limit loses. A model can be talked into a bad price, can spend more than it was allowed to, and can't prove afterwards what was agreed.

## What it does

**OpenArbiter** is a small public service that any website or agent can use to agree on a price. The seller seals the lowest price it accepts. The buyer seals the most it will pay. Fixed code, not a model, works out one price or says that there is no agreement. Both sides get a signed receipt that anyone can check.

**Oja** ("market" in Yoruba) is the first website that uses it: a Lagos foodstuff market with two agents. You tell the assistant what you need, how soon and the most you would pay. It shows you the bid before it is sealed, brings back ranked offers, and buys only when you confirm. You can do the same by hand, with no AI key.

**Tundolari Foodstuff** is one demo seller's own shop on another address. Its assistant answers from the shop's own facts. For live prices it asks Oja's agents, after you agree on a card that shows the request.

The sellers and prices are invented, and no money moves. The pages say so.

## Technological Implementation

**How it works**

1. **Sealed bids.** Each limit goes to OpenArbiter, and the other side never gets it: not in an offer, a receipt or the public log. If you type your maximum in the chat, the AI provider that you chose sees it.
2. **One public rule.** The price is the middle of the range where both limits meet, placed on a price step. The same inputs give the same price every time.
3. **Signed receipts.** Each deal ends in a record signed with ECDSA P-256. Oja checks it in the browser against a key pinned in the site. Every step also goes into a log in which each entry holds the hash of the one before.
4. **Two agents that act through the page.** Oja's front agent talks to you, and a second one makes the deals. They read the market, seal a bid and accept an offer only through the page's own functions.
5. **Agents across websites.** The shop's assistant runs Oja's network in your browser, with your own key. The key never goes to the other site.
6. **Four currencies.** Naira, US dollars, euros and USDC. The demo market lists goods in all of them but euros. A deal's money is never converted, and the receipt signs the currency's standard id.

**Evidence**

| Claim | Evidence |
| --- | --- |
| It is live and does what it says | On production, 29 Dec 2026: one simulated deal, seven receipts verified in naira, US dollars and USDC, and the whole log checked. The model was scripted ([record](https://github.com/maxchichar/open-arbiter/blob/main/docs/rpi/receipt-focus/results.md)) |
| The code is tested | More than 700 automated tests, all passing on `main`, and browser checks in Chromium, Firefox and WebKit on [every change](https://github.com/maxchichar/open-arbiter/actions) |
| It meets the challenge's spec | The challenge's own conformance check passed for both sites on production, without its optional request to a real model (same record) |
| Two sites work together safely | 13 of 13 checks with a scripted model: the key never reaches the other site, and a broken network, a cycle, too many calls or a refused origin is stopped ([summary](https://github.com/maxchichar/open-arbiter/blob/main/docs/rpi/sprint-2/interop-summary.md)) |
| A hostile seller can't make the agent buy | A listing title orders the model to reveal limits, to buy or to change the terms, and the test's scripted model obeys completely. Nothing is bought without the dialog, and no seller's lowest price reaches the model ([results](https://github.com/maxchichar/open-arbiter/blob/main/docs/rpi/sprint-2/injection-results.md)) |
| It works with a real model | One bid and one purchase by hand on staging, 29 Dec 2026, with Google's `gemini-3.5-flash-lite`. This is one run, not a success rate. With a real model on production: **[UNVERIFIED]**, no run is recorded |

## Design

**A person decides, and can see what they decide on**

- Sealing a bid opens a dialog with the item, the quantity and your maximum. Accepting an offer opens another with the seller and the price. The page's code opens them, not the model, so a model that is wrong or tricked can't buy by itself.
- You can use the whole market by hand. The assistant is a second way in, not the only one.
- Before another site's agents are asked, a card shows which site it is and the exact request.
- After a purchase the focus goes to the receipt, and the page says it once for screen readers.
- Each page says that it is a demo and that no money moves.
- **[UNVERIFIED]** OpenArbiter's own page opens with a deal that you work yourself. Then you play the buyer and hunt for a sealed limit: each deal narrows it to one price step, never less. The same page checks any receipt in your browser. It has been on staging since 30 Dec 2026 and reaches production with the next production run; take this out if it doesn't go live.

**Evidence**

| Claim | Evidence |
| --- | --- |
| One design system for three pages | [`design/`](https://github.com/maxchichar/open-arbiter/blob/main/design/README.md): shared parts, a theme for each page, light and dark |
| Usable by keyboard, and with little sight | Automated checks in three browsers: every control reached by keyboard, visible focus, contrast in light and dark, zoom to 400%, reduced motion. A check on staging stood in for a screen reader ([record](https://github.com/maxchichar/open-arbiter/blob/main/docs/rpi/design-overhaul/screen-reader-check/README.md)). With a real screen reader or a real phone: **[UNVERIFIED]** |
| Fast on a slow phone network | On production, 29 Dec 2026, on an emulated 3G network from a GitHub runner (below) |

| Page | Main content | Usable | Assistant ready |
| --- | --- | --- | --- |
| Oja | 1.6 s | 2.2 s | 3.5 s |
| Tundolari Foodstuff | 1.5 s | its text needs no script | 3.7 s |
| OpenArbiter | 0.9 s | 1.7 s | no assistant |

## Potential Impact

**Any site or agent can use it today.** OpenArbiter isn't part of Oja: it is a public service with its own address, and its code is open (Apache 2.0). Anyone can also run their own.

| What others can take | Where |
| --- | --- |
| Price agreement over HTTP or MCP | the [quickstart](https://github.com/maxchichar/open-arbiter/blob/main/docs/quickstart.md) goes from nothing to a checked deal, and tests run its code |
| A client in one JavaScript file | [`arbiter-client.js`](https://github.com/maxchichar/open-arbiter/blob/main/sites/oja/js/arbiter-client.js), with no dependencies |
| A complete example page for your own site | [quickstart, section 4](https://github.com/maxchichar/open-arbiter/blob/main/docs/quickstart.md#4-put-it-on-your-own-site), checked in three browsers |
| An offline receipt check | [one command](https://github.com/maxchichar/open-arbiter#check-a-receipt-yourself-offline), with nothing to install but Node |
| Oja's live catalogue, for other sites' agents | list `https://oja-production.openarbiter.workers.dev/oja_market` as a tool |
| A problem report to the challenge's runtime | [agentic-web #391](https://github.com/cognizant-ai-labs/agentic-web/issues/391) |

**Who it is for:** small sellers and buyers whose agents have to agree on a price with a stranger's agent. A Lagos food market, where haggling is normal, is the example.

### How it could pay for itself

Planned; nothing is charged today, and nothing below is built ([plan](https://github.com/maxchichar/open-arbiter/blob/main/docs/production-plan.md#business-after-submission)). A marketplace would pay a small fixed fee for each signed receipt. The first 1,000 receipts a month are free.

| Size of the deal | Fee |
| --- | --- |
| Under $100 | $0.05 |
| $100 to $10,000 | $0.50 |
| Over $10,000 | $5.00 |

The size is the list price times the quantity, fixed when the bid is made. So OpenArbiter never earns more because the agreed price is higher. For a deal in naira or euros, the Central Bank of Nigeria's official rates, saved once a day, choose the band. Each receipt would record the rates it used, so an invoice can be checked. The money of a deal is never converted.

### What's next

From the [production plan](https://github.com/maxchichar/open-arbiter/blob/main/docs/production-plan.md); none of it is done:

- Sellers sign the agreement too, and keep their lowest price on their own server instead of ours
- A written specification of the pricing rule, with schemas and test cases, so that others can build a compatible service
- A second seller's shop on its own address, and an MCP service for sellers
- Oja's assistant without a key, paid for by the site within a daily limit. It is built, and not published yet

## Quality of the Idea

Many agents can chat about a price. What matters here is what happens to the limits, and what is left as proof.

- **It says what it leaks.** Any agreed price says something about the limits behind it. Here that is bounded: however many deals someone makes, they narrow a seller's lowest price to no less than one price step. A step is 1.25% to 2.5% of the unit's list price, and more for very cheap items. The bound is stated, proved and tested, instead of a promise that nothing leaks ([ADR 0001](https://github.com/maxchichar/open-arbiter/blob/main/docs/decisions/0001-price-leakage-policy.md)).
- **No model decides money.** The AI helps you say what you want. The price comes from [one file of plain code](https://github.com/maxchichar/open-arbiter/blob/main/arbiter/src/mechanism.js), and your confirmation from the page.
- **You don't have to trust the page.** The receipt check works offline, without our servers.
- **It is shared, not built into one shop.** The same service serves Oja, a page on your own site, or an agent over MCP.
- **It never earns more from a higher price.** The planned fee depends on the size of the deal before the haggling, so the arbiter has no side.

## How it meets each requirement

| Requirement | Where |
| --- | --- |
| A public agentic website | [Oja](https://oja-production.openarbiter.workers.dev/) and [Tundolari Foodstuff](https://tundolari-foodstuff.pages.dev/). The new design has been live on both, and on [OpenArbiter's own page](https://open-arbiter-production.openarbiter.workers.dev/), since 29 Dec 2026 ([record](https://github.com/maxchichar/open-arbiter/blob/main/docs/rpi/design-overhaul/production-results.md)) |
| A public, conforming agent network (`.json`) | [`oja_market.network.json`](https://oja-production.openarbiter.workers.dev/oja_market.network.json), two agents, and [`tundolari_shop.network.json`](https://tundolari-foodstuff.pages.dev/tundolari_shop.network.json). The challenge's own conformance check passed for both on production on 29 Dec 2026, without its optional request to a real model ([record](https://github.com/maxchichar/open-arbiter/blob/main/docs/rpi/receipt-focus/results.md)) |
| The browser runtime | [`runtime/index.js`](https://oja-production.openarbiter.workers.dev/runtime/index.js), an unchanged copy at a pinned version; a test checks every file |
| An interface for people or agents | Oja's page and chat for people. For agents: Oja's network, and OpenArbiter over HTTP and MCP |
| The network interacts with the site | The agents read the market, seal a bid and accept an offer through the page's own functions |
| Model and key settings | The visitor's own key, by sign-in (Otari, OpenRouter) or pasted. The key stays in the browser and goes only to the chosen provider. Sign-in is tested against a stand-in; with a real account it is **[UNVERIFIED]** |
| Interacts with other agentic websites | Tundolari Foodstuff calls Oja's network from another address. Oja shares its catalogue with every site |
| Safe composition (spec section 6) | The key never reaches the other site, private fields only if the network names them, and a broken network, a cycle, too many calls or a refused origin is stopped. With a scripted model, 13 of 13 checks passed on production in Chrome and Firefox on 25 Dec 2026, with the version of that day, and on staging in three browsers on 29 Dec, with today's. Today's version on production: **[UNVERIFIED]**. One known gap in the challenge's runtime isn't counted: it runs a network in which two agents have the same name ([summary](https://github.com/maxchichar/open-arbiter/blob/main/docs/rpi/sprint-2/interop-summary.md)) |
| Video under 2 minutes, public on YouTube, with you explaining it and not AI-generated | **[OWNER TO FILL: YouTube link]** ([script](https://github.com/maxchichar/open-arbiter/blob/main/docs/submission/video-script.md)) |
| Screenshots | **[UNVERIFIED]** none taken yet ([plan](https://github.com/maxchichar/open-arbiter/blob/main/docs/submission/screenshots.md)) |
| Source code | [github.com/maxchichar/open-arbiter](https://github.com/maxchichar/open-arbiter), Apache 2.0 |

## Limits

- Settlement is simulated. A receipt shows what was agreed, not that anyone paid or delivered.
- OpenArbiter's operator can see both sealed limits. They are sealed from the other side.
- Sellers get their key from the operator. Nobody checks who they are.
- One log orders every write, so it suits a small market today, not a large one.
- **[UNVERIFIED]** During judging, one bid asks for at most 10 units, and one address can start 5 negotiations per item a day, so that the demo stock lasts for every judge. Both reach production with the next production run.

## Earlier work in this repository

> This repository was first used for another project of mine, a Discord bot in Python: one commit, on 21 July 2026. I deleted all seven of its files on 23 November 2026 and reused the repository. None of its code is in OpenArbiter or Oja, and the old commit is still in the public history. OpenArbiter begins with commit [`7a81755`](https://github.com/maxchichar/open-arbiter/commit/7a81755) of 23 November 2026, a first version of the service and of Oja. It was written that day, after the challenge opened on 12 November, with AI assistance, and imported in one commit. It includes the challenge's own browser runtime, unchanged, and page files adapted from the challenge's examples (Apache 2.0). Everything since is in the commits after it. Built with AI assistance (Claude and Claude Code); all design decisions and approvals are mine.

## Otari feedback

**[OWNER TO FILL]** after your try with a real account:

- **Otari account email:** [OWNER TO FILL]
- **What you tried, and what happened:** [OWNER TO FILL]
- **One problem:** [OWNER TO FILL]
- **One suggested improvement:** [OWNER TO FILL]

Problems logged so far, found without a real account: [the log](https://github.com/maxchichar/open-arbiter/blob/main/docs/otari-feedback.md).

## Built with

JavaScript, Cloudflare Workers, D1, KV and Pages, Web Crypto (ECDSA P-256), MCP, the challenge's browser runtime, Playwright and axe.

## Still missing, per criterion (don't paste)

| Criterion | Missing | Who, and by when |
| --- | --- | --- |
| **Technological Implementation** | A run with a real model on production, with Oja and with the shop | You, with your key, after the production run |
| | A sign-in with a real Otari or OpenRouter account | You; it also gives the Otari feedback |
| | The 13 checks between the two sites on production with today's version | Claude, read only, if you allow it |
| **Design** | The arbiter's new page, and the caps of 10 units a bid and 5 negotiations a day, on production | On staging since 30 Dec. Your approval of the [combined production list](../rpi/combined-rollout/production-commands.md), before the code freeze on 7 Jan |
| | A real phone, a real screen reader, real Safari | You; [the checklist for the arbiter's page](https://github.com/maxchichar/open-arbiter/pull/91) is in #91. Oja has none yet |
| | Screenshots | You, after the production run ([plan](screenshots.md)) |
| **Potential Impact** | The two sites on the challenge's community list | Ready on your fork; you open it |
| | Somebody else who has tried it | You: one person or one other team before 9 Jan would say more than any text here. A post for "Show and tell" is drafted |
| | A judge who has no key can only haggle by hand | The free assistant (#80) waits for your Google billing steps; without it, the text has to say so clearly |
| **Quality of the Idea** | A check of the claims against other entries. At least three others have an arbiter or sealed bids: Guild Street's Tally House, FairRelay and Mattering. The text doesn't say "first" or "only"; keep it so | You, when you read it |
| | The video has to show the idea in its first 12 seconds | You ([script](video-script.md)) |

**Not tied to one criterion:** the video, the Otari email and feedback, your answer to every mark above.

## Before you submit (don't paste)

- [ ] Read the rules page: deadline, video, images, team, the wording of the four criteria, and what it says about work or repositories from before the challenge. Compare that, and the opening date of 12 November, with "Earlier work in this repository" above
- [ ] Replace every mark above: `[OWNER TO FILL]`, `[UNVERIFIED]` and `[CHECK]`. Open every link in a private window
- [ ] Merge this branch first, or the links to `docs/submission/` don't work
- [ ] After the production run, bring the dates and results in the evidence tables up to date
- [ ] Submit a day early: 10 Jan. The form can usually be edited until the deadline **[CHECK]**
