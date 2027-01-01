# Production: the red-team fixes (one list; done)

**All of it ran on 1 Jan 2027, 23:19 to 23:56 UTC, with the owner's go: [results](production-results.md).** The text below is the list as approved. Staging had the same steps twice on 1 Jan 2027, the second time from this commit: [results](staging-results.md).

**What changes for visitors**

| Site | Now | After |
| --- | --- | --- |
| Arbiter, `217c87b` | bids on invented items are written and have no cap; each IPv6 address is another buyer; some bad MCP input gives 500, or an answer that isn't JSON-RPC | refused before anything is written; an IPv6 /64 is one caller; always a JSON-RPC error. **The page, the prices, the caps and the receipts stay** |
| Oja, `217c87b` | on a phone the bid box's buttons are out of sight; it names one kind of goods; after a lost answer or too many requests the page stays wrong | buttons in view, with no text below them; all kinds named; the page asks again by itself |
| Storefront, `fc8ad6b` | Oja's address in an answer is plain text | it is a link. The live version is also older than Oja's, so this is its first deploy since 29 Dec |

No migration, secret, key, listing, stock or KV change. **No bid and no deal is made on production.** On the arbiter's deploy, IPv6 visitors' counts for that day start again once.

**Names:** `D` = the commit to deploy, `50dc84aa2a7a65f97e65c9c6138fac603a4eb6df` (#92 to #95). `A=https://open-arbiter-production.openarbiter.workers.dev`, `O=https://oja-production.openarbiter.workers.dev`, `T=https://tundolari-foodstuff.pages.dev`, `K=~/.config/open-arbiter/production`, `E=~/oa-evidence/red-team-production`, `C=~/oa-evidence/red-team` (the scripts of the cases). Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. It runs from a clean worktree at `D`. Steps in **bold** change state.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| P0 | `git rev-parse HEAD`; `git status --porcelain`; CI of `D`; `npm ci`; `git diff --stat D origin/main -- arbiter sites design scripts package.json package-lock.json` | read; installs packages here | `D`, clean, green, no difference |
| P1 | `$A/health`; save `$A/` (as a page), `$A/v1/catalog`, `$O/`, `$O/vendor`, `$T/`; full verify; `npx wrangler deployments list --env production` in `arbiter/` and `sites/oja/`; `npx wrangler pages deployment list --project-name tundolari-foodstuff`; `SEED_KEYS_OUT=$K/seed-keys.json node arbiter/scripts/restock.mjs $A --stock 200 --dry-run` | read | **the undo targets:** arbiter `493fbcfa-15d4-4950-8c67-b97957a6a4e3`, Oja `8e4d630b-bf7b-4351-abb5-c890db9b7ee3`, storefront `8f391c44-ae9f-4037-b434-00cb5d907a24`. `ok`; note the event count `n`. No listing below 50 |
| P2 | `npm run deploy:<arbiter\|oja\|tundolari> -- production --files --dry-run`, and the same without `--files` | read | "the live … unchanged"; folders `/ui/v/0da3fca65b61d81f/` (as now), `/v/9cf4ea8a51b42e71/`, `/v/f712ebb9081620b0/`; without `--files`, Oja and the storefront say "NOT YET POSSIBLE", because their files aren't there yet; 5 bids per item a day, 10 units, 100 requests a minute; production's bindings only |
| **P3** | `npm run deploy:arbiter -- production --confirm-production --files` | **changes state**: the arbiter's new code, the same page | record the version |
| P4 | `$A/health`; `$A/` against P1's copy; `node scripts/check-served.mjs arbiter production`; `node scripts/check-headers.mjs $A dist/arbiter-production/_headers --site arbiter`. **At least 60 s after P3** | read | git = `D`, key `b737437804620e87`; the page byte for byte; every file as built; every rule served |
| P5 | `ARB=$A node $C/staging_http.mjs`; a minute later `ARB=$A node $C/mcp_errors.mjs`; full verify. **Only after P4 shows `D`: on the old code these would be real bids** | everything is refused, so nothing is written | both end with ALL OK: 25 of 25 invented items `422`, every refusal of `/mcp` a JSON-RPC error, no 500; still `n` events unless a visitor dealt meanwhile |
| **P6** | together: `node $C/poll.mjs $A $E/<P1's page> 50dc84aa2a7a`, and 4 s later `npm run deploy:arbiter -- production --confirm-production` | **changes state**: the same code and page, without the first step's mark | record the version; every read the same page, and healthy. (The usual watch can't end here, because the page doesn't change) |
| P7 | as P4, **at least 60 s after P6** | read | as P4 |
| **P8** | `npm run deploy:oja -- production --confirm-production --files` | **changes state**: Oja's old pages with the new files | record the version |
| P9 | `node scripts/check-served.mjs oja production`; P1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-production/_headers`. **At least 60 s after P8** | read | every file as built; both pages the same; every rule served |
| **P10** | together, the watch in the background and without a time limit: `node scripts/check-served.mjs oja production --watch`, and 6 s later `npm run deploy:oja -- production --confirm-production` | **changes state**: Oja's new pages | record the version; no file missing or of another version |
| P11 | as P9, without comparing the pages | read | as P9 |
| **P12** | `npm run deploy:tundolari -- production --confirm-production --files` | **changes state**: the storefront's old page with the new files | record the deployment |
| P13 | as P9, for `tundolari`: `$T`, `--site tundolari` | read | as P9 |
| **P14** | as P10, for `tundolari` | **changes state**: the storefront's new page | as P10 |
| P15 | as P13, without comparing the page | read | as P13 |
| P16 | `MODE=production CASES="bid link" python3 $C/staging_pages.py` with `B=chromium`, `firefox`, `webkit` (scripted model, started here) | read: the bid is declined, so nothing is sent | buttons in view at 390 × 844 and 390 × 664, no text below them; three kinds named; the link opens Oja |
| P17 | full verify; `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_teq9yHBcimqPq7mr=2:USD:42.24 rct_LkBAHAAlSPlyU8uZ=2:USDC:11.84 rct_-9veHsIx_WD1Twxx=2:NGN:45600`; `gh workflow run load-check.yml --ref main -f where=production`; `gh workflow run conformance.yml --ref main` | read | `ok`, `n` events unless a visitor dealt; four valid; every page within its size and time; PASS |

**Time:** the first staging run took 42 minutes with every check; the second took over three hours, because of the connection. Not between 01:55 and 02:10 UTC.

## Undo: only after a failed check, with your approval at the time

| After | Back to | Command |
| --- | --- | --- |
| P3 | `493fbcfa-15d4-4950-8c67-b97957a6a4e3` | in `arbiter/`: `npx wrangler rollback <version> --env production -m "undo" -y` |
| P6 | P3's version: the same code. To leave the new code, `493fbcfa…`: the page is the same, so one go is enough | the same |
| P8 | `8e4d630b-bf7b-4351-abb5-c890db9b7ee3` | in `sites/oja/`: the same |
| P10 | P8's version. Never past it in one go | the same |
| P12 | `8f391c44-ae9f-4037-b434-00cb5d907a24` | in the Cloudflare dashboard (wrangler has no command for Pages) |
| P14 | P12's deployment. Never past it in one go | the same |

The three sites don't depend on each other's new version, so one can be undone alone. The database is the same before and after.

## Not shown by this list

- **The IPv6 rule on a real IPv6 connection.** It is proven on a local Worker only. The owner accepted that on 1 Jan 2027; the test on staging from a host with IPv6 comes after the submission (P6.10 in the [production plan](../../production-plan.md)).
- **A lost answer and the request limit on production.** The first needs a deal, and the second would lock out real visitors behind the same address. Both are shown on staging.

## Rules

- Stop at the first unexpected result and report. A read that fails on the network may be repeated; every output is kept.
- **A steady connection first:** `bash $C/steady.sh` must say STEADY (the largest file whole five times in a row, then 15 small reads) before P3, P6, P8, P10, P12 and P14. On staging the connection dropped during a second step on 1 Jan 2027: two tries of Oja's deploy failed, and the storefront's changeover went unwatched.
- A deploy that fails on the network is repeated only after the deployments list shows that no new version came. Before repeating P10 or P14, run that site's deploy with `--files --dry-run`: the failed try has already built the new page over the folder that the watch reads at its start, and the watch would then report a false mix.
- Nobody else deploys during the run. Any step not listed is named before it is run.
