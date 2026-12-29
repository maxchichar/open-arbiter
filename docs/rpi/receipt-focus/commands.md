# Oja: the focus on the receipt and one more try when the arbiter is busy (staging done, [results](results.md); production waits for the owner)

One list for staging, then production, to be finished **before 7 Jan 2027**. Only Oja is deployed. The arbiter and the storefront stay as they are.

**From:** `D` = the head of `main` after these three are merged, each with your approval and green CI: #83 (`check-headers`), #81 (busy) and this pull request.

**What ships** (against `fc8ad6b`, which runs on staging and production):

| File | Change |
| --- | --- |
| `js/app.js` | after confirming, the focus goes to the receipt ([record](README.md)) |
| `js/arbiter-client.js`, `js/market.js`, `site-actions.js` | when the arbiter answers "busy", and only then, the page asks once more ([record](../busy-retry/README.md)) |

No migration, listing, secret, key or KV change. No change to the policy, `runtime/`, the network, the tool texts, the bridge's callers or what is shared.

**A deal on production this time (L8).** The last run made none, because the code that sends a bid and a purchase hadn't changed. #81 changes it, so I recommend one simulated deal there: 1 bag of garri, from the form. It also shows the focus on the receipt. If you'd rather not, strike L8; the rest stands.

**Names:** `A`, `O` and `S` are the arbiter's, Oja's and the storefront's addresses in that environment; `E=~/oa-evidence/oja-focus-busy`; `V=docs/rpi/design-overhaul/screen-reader-check/check.py`. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. The scripted model (`node sites/oja/tests/fake-llm.mjs 8799`) runs here from K7 to K9 and from L7 to L9. Steps in **bold** change state.

## Staging

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| K0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; CI of `D`; `npm ci`; `npx wrangler --version`; `npm audit`; `npm run design -- --check` | read; installs packages here | `D`, clean, green; wrangler 4.172.1; 0 advisories |
| K1 | `$A/health`; save `$O/`, `$O/vendor`; full verify; `npx wrangler deployments list --env staging` in `sites/oja/` | read | arbiter healthy at `8fae1a1`; `ok`, event count `n`; Oja `30705b2a-a5ad-43b9-8295-7e3b788d4522`, the undo target |
| K2 | `npm run deploy:oja -- staging --files --dry-run` | read: builds, uploads nothing | the new folder is `/v/6370dbe55c249cbb/`; no production address or key in the build |
| **K3** | `npm run deploy:oja -- staging --files` | **changes state**: the old pages with the new files | record the version |
| K4 | `node scripts/check-served.mjs oja staging`; K1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-staging/_headers`. **At least 60 s after K3** | read | every file as built; both pages the same; **no finding at all** |
| **K5** | together: `node scripts/check-served.mjs oja staging --watch`, and 5 s later `npm run deploy:oja -- staging` | **changes state**: the new pages | record the version; no file missing or of another version |
| K6 | as K4, without comparing the pages. **At least 60 s after K5** | read | as K4 |
| K7 | `VERIFY_ONLY=1 VERIFY_RECEIPTS=<the fifteen of J17> OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | read | all valid; 0 policy violations |
| **K8** | `BROWSER=<chromium, firefox> LIVE=1 PART=oja REPO=. SITE_URL=$O ARBITER_URL=$A python3 $V`, both together | **changes data**: two simulated deals | every line ok: the focus on the receipt, named and visible, still there after 65 s; announced once |
| **K9** | `OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | **changes data**: four simulated deals, one through the chat | every receipt valid; five model calls each for the chat's bid and purchase; 0 policy violations |
| K10 | together: `cross-site.yml`, `load-check.yml -f where=staging`, `conformance.yml`, all with `--ref main` | read | green; X5b is the known gap; the pages within their sizes and times |
| K11 | full verify; `check-receipts.mjs staging` with the six new receipts | read | `ok`, `n + 24` events unless somebody dealt meanwhile; six valid |

A short report follows. Production starts only when you say so.

## Production

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| L0 | as K0; staging's Oja still serves exactly the files of `D` | read | as K0 |
| L1 | `$A/health`; save `$O/`, `$O/vendor`, `$A/v1/catalog`; full verify; Oja's deployments list | read | arbiter `67af4037-f441-4344-97d2-7867b31667ac`; `ok`, event count `n` (52 after the [restock](../restock/results.md), more if somebody dealt since); Oja `41273f1d-17f5-4544-96eb-80d6d143ce7b`, the undo target |
| L2 | `npm run deploy:oja -- production --files --dry-run` | read | the new folder is `/v/24aaf6412c0150b4/`; no staging address or key in the build |
| **L3** | `npm run deploy:oja -- production --confirm-production --files` | **changes state**: the old pages with the new files | record the version |
| L4 | as K4, on production. **At least 60 s after L3** | read | as K4: **no finding at all** |
| **L5** | together: the watch, and 5 s later `npm run deploy:oja -- production --confirm-production` | **changes state**: the new pages | as K5 |
| L6 | as K6, on production. **At least 60 s after L5** | read | as K6 |
| L7 | as K7, with the six receipts of G21 | read | six valid; 0 policy violations |
| **L8** | as K8, in Chromium only | **changes data**: one simulated deal in production's public log, 1 bag from the stock | as K8 |
| L9 | `load-check.yml -f where=production`; `conformance.yml`; `cross_site_check.py` from here, as G20 | read | as G19 and G20 |
| L10 | full verify; `check-receipts.mjs production` with the six receipts and L8's | read | `ok`, `n + 4` events unless somebody dealt meanwhile; seven valid |

## Rules

- **Stop at the first unexpected result, and report.** Any undo needs your approval at the time. A read that fails on the network may be repeated; every output is kept.
- A deploy that fails on the network is repeated only after the deployments list shows that no new version came.
- **Not between 01:55 and 02:10 UTC.** Any step not listed here is named before it is run.

## Undo (only after a failed check, with your approval)

| After | Back to | Command, in `sites/oja/` |
| --- | --- | --- |
| K3 or L3 | K1's or L1's version | `npx wrangler rollback <version> --env <env> -m "undo" -y` |
| K5 or L5 | K3's or L3's version: the old pages with both pages' files. Never past it in one go | the same |

A deal made in K8, K9 or L8 stays in the public log; it can't be undone and does no harm.

## Not shown by this list

- The arbiter really being busy on a deployed site: that can't be arranged from outside. The repeat was tested here in three browsers with a made-up "busy".
- A real model, and a real screen reader.
