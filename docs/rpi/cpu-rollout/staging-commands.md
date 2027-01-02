# Staging: the cheaper arbiter and the free-key guide (a list for approval; nothing has run)

Two sites: the arbiter ([#98](https://github.com/maxchichar/open-arbiter/pull/98)) and Oja ([#99](https://github.com/maxchichar/open-arbiter/pull/99)). The storefront doesn't change, so it isn't deployed. Production follows only after this list passes: [production](production-commands.md). Both must be live before 7 Jan 2027.

**What changes**

| Site | Now, `50dc84aa` | After |
| --- | --- | --- |
| Arbiter | an accept takes 7.7 ms of CPU in the median, a resolve 7.8, the nightly check 8.9 | fewer database trips, and a rehearsal at start-up. The answers, receipts, log and page stay |
| Oja | visitors without a key get links only | a guide to a free Google key beside the key field |

No migration, secret, key, setting or stock change.

**Before it starts:** #98 and #99 are merged (each needs your approval) and CI on `main` is green. `D` = that commit. Its files must be exactly the tested ones: `git rev-parse 'D^{tree}'` = `bc04fa306e5bae5bc02af69a93166a30b3fccc35`.

**Names:** `A=https://open-arbiter-staging.openarbiter.workers.dev`, `O=https://oja-staging.openarbiter.workers.dev`, `C=~/oa-evidence/red-team`, `M=~/oa-evidence/arbiter-cpu`, `E=~/oa-evidence/cpu-staging`. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. It runs from a clean worktree at `D`. Steps in **bold** change state.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| S0 | `git rev-parse HEAD 'HEAD^{tree}'`; `git status --porcelain`; CI of `D`; `npm ci` | read; installs packages here | `D`, the tree above, clean, green |
| S1 | `$A/health`; save `$A/` (as a page), `$A/v1/catalog`, `$O/`, `$O/vendor`; full verify; `npx wrangler deployments list --env staging` in `arbiter/` and `sites/oja/` | read | **the undo targets:** arbiter `815dd255-ea8a-4af4-bfc1-431c1927ad1a`, Oja `a3ec31ed-c477-42c0-a5cd-03956a212c73`. `ok`; note the event count `n` |
| S2 | `npm run deploy:<arbiter\|oja> -- staging --files --dry-run` | read | "the live … unchanged"; folders `/ui/v/0da3fca65b61d81f/` (as now) and `/v/056256b3e9590505/`; staging's bindings only |
| **S3** | `npm run deploy:arbiter -- staging --files` | **changes state**: the arbiter's new code, the same page | record the version and the start-up time it prints |
| S4 | `$A/health`; `$A/` against S1's copy; `node scripts/check-served.mjs arbiter staging`; `node scripts/check-headers.mjs $A dist/arbiter-staging/_headers --site arbiter`. At least 60 s after S3 | read | git = `D`, key `07b28474641bdfb3`; the page byte for byte; every file as built; every rule served |
| **S5** | together: `node $C/poll.mjs $A $E/<S1's page> <D, 12 characters>`, and 4 s later `npm run deploy:arbiter -- staging` | **changes state**: the same code, without the first step's mark | record the version; every read the same page, and healthy |
| S6 | as S4, at least 60 s after S5 | read | as S4 |
| S7 | full verify, first thing on the new code | read | `ok`, `n` events: the new code accepts the whole log written by the old one |
| **S8** | `node $M/deals.mjs $A 10 $E/deals.json`; then full verify | **writes: 10 deals of 1 unit, 40 events**, scripted, no model and no key. About 6 minutes | 10 of 10 deals; `ok`, `n` + 40 events |
| S9 | `node scripts/check-receipts.mjs staging <two receipts from S8, one from before>` | read | all valid against the pinned key: same format, old and new |
| S10 | 10 minutes after S8: `node $M/measured.mjs $E/deals.json staging` | read | **accept and resolve under 5 ms in the median**; every status `success` |
| S11 | `node $C/staging_http.mjs`; a minute later `node $C/mcp_errors.mjs` | everything is refused, so nothing is written | both end with ALL OK |
| **S12** | `npm run deploy:oja -- staging --files` | **changes state**: Oja's old pages with the new files | record the version |
| S13 | `node scripts/check-served.mjs oja staging`; S1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-staging/_headers`. At least 60 s after S12 | read | every file as built; both pages the same; every rule served |
| **S14** | together, the watch in the background and without a time limit: `node scripts/check-served.mjs oja staging --watch`, and 6 s later `npm run deploy:oja -- staging` | **changes state**: Oja's new pages | record the version; no file missing or of another version |
| S15 | as S13, without comparing the pages | read | as S13 |
| S16 | the guide on the live page, in Chromium, Firefox and WebKit, on a phone and a desktop | read; no key is typed | shown without a key; three steps; the link opens `https://aistudio.google.com/apikey` |
| S17 | `gh workflow run load-check.yml --ref main -f where=staging`; `gh workflow run cross-site.yml --ref main`; full verify | reads, and any bids the second workflow makes on staging | both pass; `ok`, with the new event count noted |
| **S18, you** | follow the guide with a new Google key on `$O`, ask for a bag of rice and accept | one deal, 4 events | the key is accepted, and the bid and the purchase finish. **If the key is refused, the guide doesn't go to production** |
| S19 | the morning after, after 02:10 UTC: `node $M/measured.mjs --nightly staging`; full verify | read | **the nightly check under 8 ms**, `success`; `ok`. One night is one reading, so the local ratio stays the better evidence |

**Time:** about an hour with a steady connection. Not between 01:55 and 02:10 UTC.

**If S10 or S19 misses its target,** I stop and report the numbers. Nothing is broken then: the new code is still cheaper than what runs now, and going on is your decision.

## Undo: only after a failed check, with your approval at the time

| After | Back to | Command |
| --- | --- | --- |
| S3 | `815dd255-ea8a-4af4-bfc1-431c1927ad1a` | in `arbiter/`: `npx wrangler rollback <version> --env staging -m "undo" -y` |
| S5 | `815dd255…`: the page is the same, so one go is enough | the same |
| S12 | `a3ec31ed-c477-42c0-a5cd-03956a212c73` | in `sites/oja/`: the same |
| S14 | S12's version. Never past it in one go | the same |

The database needs nothing: the new code writes the same bytes as the old one (`arbiter/test/same-records.test.mjs`), so either can continue the other's log.

## Rules

- **A steady connection first:** `bash $C/steady.sh` must say STEADY before S3, S5, S12 and S14.
- Stop at the first unexpected result and report. A read that fails on the network may be repeated; every output is kept. A deploy that fails on the network is repeated only after the deployments list shows that no new version came.
- Nobody else deploys during the run. Any step not listed is named before it is run.
