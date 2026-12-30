# Devpost text (draft, 30 Dec 2026)

For the owner to review, then paste into the form. Facts come from this repository.

- **[OWNER TO FILL]**: only you can answer.
- **[UNVERIFIED]**: no recorded evidence yet. Check it, or take the sentence out, before you submit.
- **[CHECK]**: not verified. Devpost refuses automated reading, so the requirements below are the repository's list of 27 Nov 2026. Read the rules page once more before you submit.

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

## How it works

1. **Sealed bids.** Each limit goes to OpenArbiter, and the other side never gets it: not in an offer, a receipt or the public log. If you type your maximum in the chat, the AI provider that you chose sees it.
2. **One public rule.** The price is the middle of the range where both limits meet, placed on a price step. The same inputs give the same price every time.
3. **A published bound on what a price gives away.** Any agreed price says something about the limits behind it. Here that is bounded: however many deals someone makes, they narrow a seller's lowest price to no less than one price step. A step is 1.25% to 2.5% of the unit's list price, and more for very cheap items. The proof and its tests are public ([ADR 0001](https://github.com/maxchichar/open-arbiter/blob/main/docs/decisions/0001-price-leakage-policy.md)).
4. **Signed receipts.** Each deal ends in a record signed with ECDSA P-256. Oja checks it in the browser against a key pinned in the site. A command checks it offline, with no server and nothing to install but Node. Every step also goes into a log in which each entry holds the hash of the one before.
5. **Four currencies.** Naira, US dollars, euros and USDC. The demo market lists goods in all of them but euros. A deal's money is never converted, and the receipt signs the currency's standard id.
6. **A person decides.** Sealing a bid and accepting an offer both open a dialog. The page's code opens it, not the model, so a model that is wrong or tricked can't buy by itself.

### What makes it different

- **It is shared.** Another site can use the same service with one JavaScript file, over HTTP or over MCP. The [quickstart](https://github.com/maxchichar/open-arbiter/blob/main/docs/quickstart.md) goes from nothing to a checked deal, and tests run its code.
- **It says what it leaks.** The bound is stated, explained on a public page and tested, instead of a promise that nothing leaks.
- **You don't have to trust the page.** The receipt check works without our servers.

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
| Video under 2 minutes, with the entrant on camera | **[OWNER TO FILL: YouTube link]** ([script](https://github.com/maxchichar/open-arbiter/blob/main/docs/submission/video-script.md)) |
| Screenshots | **[UNVERIFIED]** none taken yet ([plan](https://github.com/maxchichar/open-arbiter/blob/main/docs/submission/screenshots.md)) |
| Source code | [github.com/maxchichar/open-arbiter](https://github.com/maxchichar/open-arbiter), Apache 2.0 |

## How it was tested

- About 720 automated tests, all passing on `main` on 30 Dec 2026, and browser checks of all three pages in Chromium, Firefox and WebKit: keyboard, contrast, zoom, reduced motion and a slow phone network.
- **On production, 29 Dec 2026** ([record](https://github.com/maxchichar/open-arbiter/blob/main/docs/rpi/receipt-focus/results.md)): the seller's shop asked Oja's agents in Chromium, Firefox and WebKit, only after the visitor agreed, and no request to Oja carried the visitor's key. One simulated deal was made with the keyboard alone. Seven receipts, in naira, US dollars and USDC, verified, and so did the whole public log. The model was scripted.
- **Load times on production**, the same day, on an emulated 3G network from a GitHub runner:

  | Page | Main content | Usable | Assistant ready |
  | --- | --- | --- | --- |
  | Oja | 1.6 s | 2.2 s | 3.5 s |
  | Tundolari Foodstuff | 1.5 s | its text needs no script | 3.7 s |
  | OpenArbiter | 0.9 s | 1.7 s | no assistant |

- **A hostile seller:** a listing title orders the model to reveal limits, to buy or to change the terms. The test's scripted model obeys it completely. Nothing is bought without the dialog, and no seller's lowest price reaches the model ([tests](https://github.com/maxchichar/open-arbiter/blob/main/sites/oja/tests/injection.test.mjs)).
- **A real model:** one bid and one purchase by hand on staging, 29 Dec 2026, with Google's `gemini-3.5-flash-lite`. The offers and the dialog appeared, and the receipt verified. This is one run, not a success rate. With a real model on production: **[UNVERIFIED]**, no run is recorded.

## Tools others can use

- OpenArbiter itself, by HTTP or MCP, and a [browser client](https://github.com/maxchichar/open-arbiter/blob/main/sites/oja/js/arbiter-client.js) in one file
- The [offline receipt check](https://github.com/maxchichar/open-arbiter#check-a-receipt-yourself-offline)
- The [quickstart](https://github.com/maxchichar/open-arbiter/blob/main/docs/quickstart.md), with a complete example page
- A problem report to the challenge's runtime: [agentic-web #391](https://github.com/cognizant-ai-labs/agentic-web/issues/391)

## Limits

- Settlement is simulated. A receipt shows what was agreed, not that anyone paid or delivered.
- OpenArbiter's operator can see both sealed limits. They are sealed from the other side.
- Sellers get their key from the operator. Nobody checks who they are.
- One log orders every write, so it suits a small market today, not a large one.

## Pricing

Planned; nothing is charged today, and nothing below is built ([plan](https://github.com/maxchichar/open-arbiter/blob/main/docs/production-plan.md#business-after-submission)). A marketplace would pay a small fixed fee for each signed receipt. The first 1,000 receipts a month are free.

| Size of the deal | Fee |
| --- | --- |
| Under $100 | $0.05 |
| $100 to $10,000 | $0.50 |
| Over $10,000 | $5.00 |

The size is the list price times the quantity, fixed when the bid is made. So OpenArbiter never earns more because the agreed price is higher. For a deal in naira or euros, the Central Bank of Nigeria's official rates, saved once a day, choose the band. Each receipt would record the rates it used, so an invoice can be checked. The money of a deal is never converted.

## What's next

From the [production plan](https://github.com/maxchichar/open-arbiter/blob/main/docs/production-plan.md); none of it is done:

- Sellers sign the agreement too, and keep their lowest price on their own server instead of ours
- A written specification of the pricing rule, with schemas and test cases, so that others can build a compatible service
- A second seller's shop on its own address, and an MCP service for sellers
- Oja's assistant without a key, paid for by the site within a daily limit. It is built, and not published yet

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

## Before you submit

- [ ] Read the rules page: deadline, video, images, team, and what it says about work or repositories from before the challenge. Compare that, and the opening date of 12 November, with "Earlier work in this repository" above
- [ ] Replace every mark above: `[OWNER TO FILL]`, `[UNVERIFIED]` and `[CHECK]`. Open every link in a private window
- [ ] Merge this branch first, or the links to `docs/submission/` don't work
