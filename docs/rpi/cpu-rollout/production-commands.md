# Production: the cheaper arbiter and the free-key guide (a list for approval; nothing has run)

Only after the [staging list](staging-commands.md) has passed, your own test with a new Google key (S18) included. **Live before 7 Jan 2027.** To keep a day in hand, I suggest staging by 3 Jan, its nightly check on the 4th, and production on the 4th or 5th.

**What changes for visitors**

| Site | Now, `50dc84aa` | After |
| --- | --- | --- |
| Arbiter | an accept takes 9.7 ms of CPU in the median, a resolve 8.8 and the nightly check 12.1, of the Free plan's 10 | about half, by the local measurement. **The page, prices, caps, answers, receipts and log stay** |
| Oja | visitors without a key get links only | a guide to a free Google key beside the key field |

The storefront doesn't change, so it isn't deployed. No migration, secret, key, setting, listing or stock change. **No bid and no deal is made on production.**

**Names:** `D` = the commit that staging ran, with the files `bc04fa306e5bae5bc02af69a93166a30b3fccc35` (`git rev-parse 'D^{tree}'`). `A=https://open-arbiter-production.openarbiter.workers.dev`, `O=https://oja-production.openarbiter.workers.dev`, `K=~/.config/open-arbiter/production`, `C=~/oa-evidence/red-team`, `M=~/oa-evidence/arbiter-cpu`, `E=~/oa-evidence/cpu-production`. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. It runs from a clean worktree at `D`. Steps in **bold** change state.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| P0 | `git rev-parse HEAD 'HEAD^{tree}'`; `git status --porcelain`; CI of `D`; `npm ci`; `git diff --stat D origin/main -- arbiter sites design scripts package.json package-lock.json` | read; installs packages here | `D`, the tree above, clean, green, no difference |
| P1 | `$A/health`; save `$A/` (as a page), `$A/v1/catalog`, `$O/`, `$O/vendor`; full verify; `npx wrangler deployments list --env production` in `arbiter/` and `sites/oja/`; `SEED_KEYS_OUT=$K/seed-keys.json node arbiter/scripts/restock.mjs $A --stock 200 --dry-run` | read | **the undo targets:** arbiter `f8c22523-ef32-4648-bf1e-f55238138760`, Oja `03754f15-e0fc-4f60-b4ca-eba26c83dace`. `ok`; note the event count `n`. No listing below 50 |
| P2 | `npm run deploy:<arbiter\|oja> -- production --confirm-production --files --dry-run` | read | "the live … unchanged"; folders `/ui/v/0da3fca65b61d81f/` (as now) and `/v/ea717c4490368d9c/`; 5 bids per item a day, 10 units, 100 requests a minute; production's bindings only |
| **P3** | `npm run deploy:arbiter -- production --confirm-production --files` | **changes state**: the arbiter's new code, the same page | record the version and the start-up time it prints |
| P4 | `$A/health`; `$A/` against P1's copy; `node scripts/check-served.mjs arbiter production`; `node scripts/check-headers.mjs $A dist/arbiter-production/_headers --site arbiter`. At least 60 s after P3 | read | git = `D`, key `b737437804620e87`; the page byte for byte; every file as built; every rule served |
| P5 | full verify; `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_teq9yHBcimqPq7mr=2:USD:42.24 rct_LkBAHAAlSPlyU8uZ=2:USDC:11.84 rct_-9veHsIx_WD1Twxx=2:NGN:45600` | read | `ok`, `n` events unless a visitor dealt: the new code accepts the whole log written by the old one; four valid |
| P6 | `ARB=$A node $C/staging_http.mjs`; a minute later `ARB=$A node $C/mcp_errors.mjs`. Only after P4 shows `D` | everything is refused, so nothing is written | both end with ALL OK |
| **P7** | together: `node $C/poll.mjs $A $E/<P1's page> <D, 12 characters>`, and 4 s later `npm run deploy:arbiter -- production --confirm-production` | **changes state**: the same code, without the first step's mark | record the version; every read the same page, and healthy |
| P8 | as P4, at least 60 s after P7 | read | as P4 |
| **P9** | `npm run deploy:oja -- production --confirm-production --files` | **changes state**: Oja's old pages with the new files | record the version |
| P10 | `node scripts/check-served.mjs oja production`; P1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-production/_headers`. At least 60 s after P9 | read | every file as built; both pages the same; every rule served |
| **P11** | together, the watch in the background and without a time limit: `node scripts/check-served.mjs oja production --watch`, and 6 s later `npm run deploy:oja -- production --confirm-production` | **changes state**: Oja's new pages | record the version; no file missing or of another version |
| P12 | as P10, without comparing the pages | read | as P10 |
| P13 | the guide on the live page, in Chromium, Firefox and WebKit, on a phone and a desktop | read; no key is typed | shown without a key; three steps; the link opens `https://aistudio.google.com/apikey` |
| P14 | full verify; `gh workflow run load-check.yml --ref main -f where=production`; `gh workflow run conformance.yml --ref main` | read | `ok`; every page within its size and time; PASS |
| P15 | the morning after, after 02:10 UTC: `node $M/measured.mjs --nightly production`; full verify | read | **the nightly check under 8 ms**, `success`; `ok` |

**Accept and resolve on production are not measured by this list,** because it makes no deal there. Staging shows them (S10). After the first real deals on production I can read their times from Cloudflare.

**Time:** about 40 minutes with a steady connection. Not between 01:55 and 02:10 UTC.

## Undo: only after a failed check, with your approval at the time

| After | Back to | Command |
| --- | --- | --- |
| P3 | `f8c22523-ef32-4648-bf1e-f55238138760` | in `arbiter/`: `npx wrangler rollback <version> --env production -m "undo" -y` |
| P7 | `f8c22523…`: the page is the same, so one go is enough | the same |
| P9 | `03754f15-e0fc-4f60-b4ca-eba26c83dace` | in `sites/oja/`: the same |
| P11 | P9's version. Never past it in one go | the same |

The two sites don't depend on each other's new version, so one can be undone alone. The database needs nothing: the new code writes the same bytes as the old one.

## Rules

- **A steady connection first:** `bash $C/steady.sh` must say STEADY before P3, P7, P9 and P11.
- Stop at the first unexpected result and report. A read that fails on the network may be repeated; every output is kept. A deploy that fails on the network is repeated only after the deployments list shows that no new version came.
- Nobody else deploys during the run. Any step not listed is named before it is run.
