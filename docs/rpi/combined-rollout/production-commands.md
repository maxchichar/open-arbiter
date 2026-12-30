# Production: the arbiter's new page, the caps, and Oja's text (one list; draft, waiting for approval)

**To be done before 7 Jan 2027. Nothing here has run.** It replaces the production list in [`quantity-cap/`](../quantity-cap/production-commands.md), which counted on the page not changing.

**What changes for visitors**

| Site | Now | After |
| --- | --- | --- |
| Arbiter, `fc8ad6b` | the page of 29 Dec; any quantity up to 10,000; 20 bids per item a day | #91's page; at most **10 units a bid** (422 `quantity_over_limit`); **5 bids per item a day** from one address |
| Oja, `8a5ba84` | its assistant and page say 20 a day | they say 5. Nothing else: of Oja's 58 files and two pages, compared with the live ones on 30 Dec, one line differs, `NEGOTIATIONS_PER_ITEM_PER_DAY` in `js/config.js` |
| Storefront | | stays as it is |

No migration, secret, key, listing, stock or KV change. **No deal is made on production.**

**Before it can start, each with your approval**

1. You have tested staging and accept #91's look.
2. #91 is merged into `main` with green CI. `D` = that commit. The code is the one on staging: `git diff --stat <staging's commit> D -- arbiter sites design scripts package.json package-lock.json` shows nothing.
3. You say yes to this list.

**Names:** `A=https://open-arbiter-production.openarbiter.workers.dev`, `O=https://oja-production.openarbiter.workers.dev`, `K=~/.config/open-arbiter/production`, `E=~/oa-evidence/combined-production`. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. Steps in **bold** change state.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| Q0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; CI of `D`; `npm ci`; the diff of point 2 | read; installs packages here | `D`, clean, green, no difference |
| Q1 | `$A/health`; save `$A/`, `$A/v1/catalog`, `$O/`, `$O/vendor`; full verify; `npx wrangler deployments list --env production` in `arbiter/` and in `sites/oja/`; `SEED_KEYS_OUT=$K/seed-keys.json node arbiter/scripts/restock.mjs $A --stock 200 --dry-run` | read, with the admin token and the demo sellers' own keys | arbiter `67af4037-f441-4344-97d2-7867b31667ac` and Oja `66542367-41b1-4a9a-8ffe-3a38c5d281bd`, **the undo targets**; `ok`, event count `n`; every listing near 200 |
| Q2 | `npm run deploy:arbiter -- production --files --dry-run`, the same without `--files`, `npm run deploy:oja -- production --files --dry-run` | read | the arbiter's new folder is `/ui/v/1528b78f39ff6d0a/`, as on staging, Oja's `/v/7dec51783a811e38/`; `MANDATES_PER_ITEM_PER_DAY ("5")` and `MAX_QUANTITY_PER_MANDATE ("10")`; production's bindings only |
| **Q3** | `npm run deploy:arbiter -- production --confirm-production --files` | **changes state**: the arbiter's new code with the caps; still the old page | record the version |
| Q4 | `$A/health`; `$A/` as JSON; `$A/` as a page against Q1's copy; `node scripts/check-served.mjs arbiter production`; `node scripts/check-headers.mjs $A dist/arbiter-production/_headers --site arbiter`. **At least 60 s after Q3** | read | git = `D`, key `b737437804620e87`; 10 units, 5 a day; the old page byte for byte; every new file as built; no finding but the files "left out by this step" |
| Q5 | a bid for 11 kegs of palm oil, over HTTP and over `/mcp`; full verify. **Only after Q4 has shown the cap: without it, this would be a real bid** | refused, so nothing is written | 422 `quantity_over_limit`, `max_quantity` 10; over MCP `isError`; still `n` events |
| **Q6** | together, the watch in the background and without a time limit: `node scripts/check-served.mjs arbiter production --watch`, and 5 s later `npm run deploy:arbiter -- production --confirm-production` | **changes state**: the arbiter's new page | record the version; no file missing or of another version |
| Q7 | as Q4, without comparing the page. **At least 60 s after Q6** | read | as Q4; no finding |
| Q8 | `PAGE_LIVE=production ARBITER_URL=$A RECEIPTS="rct_I4lxJlRvDzi6qMkK…" python3 arbiter/test/page_check.py` in three browsers, with production's receipts of Q13; `gh workflow run load-check.yml --ref main -f where=production` | read | 10 of 10 in each browser, the example receipt valid; under 80 KB, usable within 5 s |
| **Q9** | `npm run deploy:oja -- production --confirm-production --files` | **changes state**: Oja's old pages with the new files | record the version |
| Q10 | `node scripts/check-served.mjs oja production`; Q1's two pages, compared; `node scripts/check-headers.mjs $O dist/oja-production/_headers`. **At least 60 s after Q9** | read | every file as built; both pages the same; no finding |
| **Q11** | together, as Q6: `node scripts/check-served.mjs oja production --watch`, and 5 s later `npm run deploy:oja -- production --confirm-production` | **changes state**: Oja's new pages | as Q6 |
| Q12 | as Q10, without comparing the pages; the served `js/config.js`; in a browser on `$O`, what the assistant reads (`website_get_market_state`) | read. **At least 60 s after Q11** | as Q10; `NEGOTIATIONS_PER_ITEM_PER_DAY = 5`; "at most 5 times per item per day" |
| Q13 | full verify; `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_teq9yHBcimqPq7mr=2:USD:42.24 rct_LkBAHAAlSPlyU8uZ=2:USDC:11.84 rct_-9veHsIx_WD1Twxx=2:NGN:45600` | read | `ok`, still `n` events unless somebody dealt meanwhile; four valid |
| Q14 | upstream's `check_site.mjs` on Oja and the storefront; the storefront asking Oja and the 13 checks of spec §6 in three browsers (`cross_site_check.py`, `interop_check.py`), with a scripted model | read; no key, no deal | PASS on both; as on 25 and 29 Dec. This also closes two marks in the Devpost text |

**Between Q3 and Q11** Oja's assistant still says 20 while the arbiter allows 5. Nothing breaks: a sixth bid gets Oja's usual sentence about the day's limit.

## Undo: only after a failed check, with your approval at the time

| After | Back to | Command |
| --- | --- | --- |
| Q3 | `67af4037-f441-4344-97d2-7867b31667ac` | in `arbiter/`: `npx wrangler rollback <version> --env production -m "undo" -y` |
| Q6 | Q3's version: the old page with both pages' files, and the caps. Never past it in one go | the same |
| Q9 | `66542367-41b1-4a9a-8ffe-3a38c5d281bd` | in `sites/oja/`: the same |
| Q11 | Q9's version. Never past it in one go | the same |

The database is the same before and after. To lift only the caps, change the two settings and deploy again ([judging runbook](../../runbooks/judging.md)).

## Rules

- Stop at the first unexpected result and report. A read that fails on the network may be repeated; every output is kept.
- A deploy that fails on the network is repeated only after the deployments list shows that no new version came.
- Not between 01:55 and 02:10 UTC. Any step not listed is named before it is run.
- Nobody else deploys during the run.

## After it

- The README section "Use OpenArbiter from your agent" (branch `agent-readme`) can go live, once you have reviewed it.
- The Devpost text: the sentence about the arbiter's page, the dates and results. The community list's request: the date of the checks.
- Your run with a real model on production, then the video and the screenshots.
- **The free assistant (#80) isn't in this list.** It has its own, after your Google billing steps.
