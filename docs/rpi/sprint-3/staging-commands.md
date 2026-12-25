# Staging: the arbiter's public page (for approval, not run)

**What ships:** the arbiter (Worker `open-arbiter-staging`) only: the page at its root, its files under `/ui/`, and `retired_at` in the published key set for a current key that has one (staging's has none, so that answer stays the same). **What doesn't:** no migration, seed, listing, deal, secret, key or KV change; no Oja or storefront deploy; nothing on production.

**From:** `C`, the head of `main` after the three Sprint 3 PRs (#55, #56 and the quickstart) are merged, with CI green. `main` stays at `C` from Y0 to Y12.

**Names:** `A=https://open-arbiter-staging.openarbiter.workers.dev`, `E=~/oa-evidence/staging-page`. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. The full verify reads the admin token from its file into a header.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| Y0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <C> --workflow ci` | read | HEAD = origin/main = `C`, clean, CI success. Else stop |
| Y1 | `curl -sS $A/health` | read | Worker `fe206787-ac19-4df0-a748-19d6402778f2`, git `eb4fec7…`, 4.0.0, 0005/0005, kid `07b28474641bdfb3` |
| Y2 | save `$A/`, `$A/.well-known/jwks.json` and `$A/v1/catalog`; full verify; checkpoint | read | JSON; 2 keys, one retired; 10 items; `ok`, `done`. Record the event count `n` (190 on 25 Dec) |
| Y3 | `npm run deploy:arbiter -- staging --dry-run` | read | builds; the bindings as before plus `ASSETS`; 7 entries read (6 files and the `ui` folder) |
| **Y4** | `npm run deploy:arbiter -- staging` | **changes state**: staging arbiter | record the version. If it fails on the network, repeat only after `/health` still shows Y1's version |
| Y5 | `curl -sS $A/health` | read | git = `C`, 4.0.0, 0005/0005, the same kid, `schema: ok`. Else undo |
| Y6 | the three files of Y2 again, compared with `cmp` | read | all three byte for byte the same: programs notice nothing. Else undo |
| Y7 | `node scripts/check-headers.mjs $A arbiter/public/_headers --site arbiter` | read | every rule served; the page to a browser, JSON to a program; sources not served |
| Y8 | `BROWSERS=chromium PAGE_LIVE=staging ARBITER_URL=$A RECEIPTS="rct_I4lxJlRvDzi6qMkK rct_Gc0W1SxVKdIS5dN0 rct_jcPK4ewXyFW_uCBH" python3 arbiter/test/page_check.py` | read (`GET` only) | 9 of 9: keys on the page = keys pinned here, three real receipts valid (one by the retired key), altered copies refused, checkpoint checked, 0 policy violations |
| Y9 | the same with `BROWSERS=firefox`, at least 60 s later (each pass makes about 45 of the 100 requests allowed per minute) | read | 9 of 9 |
| **Y10** | **undo drill:** `(cd arbiter && npx wrangler rollback fe206787-ac19-4df0-a748-19d6402778f2 --env staging -m "undo drill: public page" -y)`; then `/health`, `curl -H 'accept: text/html' $A/`, `$A/ui/page.js` | **changes state**: staging arbiter, back to Y1's version | git `eb4fec7…`; JSON at the root; 404 for the file. Cloudflare's docs say files belong to a version, but not this case (first version with files, back to one without), so it is tried here before production |
| **Y11** | the Y4 command again; then Y5 and Y7 | **changes state**: staging arbiter | as Y5 and Y7 |
| Y12 | full verify; `node scripts/check-receipts.mjs staging rct_I4lxJlRvDzi6qMkK=1:NGN:94400 rct_Gc0W1SxVKdIS5dN0=2:USD:42.24 rct_jcPK4ewXyFW_uCBH=2:USDC:11.68` | read | `ok`, `done`, still `n` events unless a visitor dealt meanwhile; three valid |

**Stop** at the first unexpected result. A read that fails on the network may be repeated; both outputs are kept. Not between 01:55 and 02:10 UTC.

**Undo** (only after a failed check, with your approval): the Y10 command, then Y5 shows git `eb4fec7…`. No data changes, so there is nothing else to undo.
