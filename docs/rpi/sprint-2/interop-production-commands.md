# Production: the spec §6 interoperability check, read-only (for approval)

**Status: run and passed, 25 Dec 2026, 12:33 to 12:45 UTC**, approved by the owner. Chrome 13 of 13, Firefox 13 of 13. The same Worker (`4f4c8fb8…`, git `f4049b1`) before and after. A full verify afterwards, read with the admin token and not on this list, still counted 38 events, so nothing was written.

**One retry:** the first I1 failed on this machine, before any request to the sites, because the fresh worktree had no installed packages (`I1-attempt1.txt`). Evidence: `evidence/interop-production-2026-12-25/`.

**What it does:** opens the production storefront in Chrome, then Firefox, on this machine, 14 cases each. One file per case is altered **inside that browser**. The model is scripted, so there's no key, no model call and no cost.

**What reaches production:** page and file reads on the two sites, and catalogue reads on the arbiter. No bid, no acceptance, no write, no token. Nothing is deployed or changed, so there's nothing to roll back.

**Rate limit:** the arbiter allows 100 requests a minute per address. The staging runs, both browsers at the same time, didn't reach it; here they run one after the other.

Run from the commit that production serves, with a clean tree. If `main` has moved on, use a separate worktree at the served commit with this branch's `sites/tundolari/tests/`.

| Step | Command | Expect |
| --- | --- | --- |
| I0 | `curl -s https://open-arbiter-production.openarbiter.workers.dev/health` | `schema: ok`; note the version |
| I1 | `npm run build:oja -- production && npm run build:tundolari -- production` | two local builds, for the expected headers; nothing is sent |
| I2 | `SHOP_URL=https://tundolari-foodstuff.pages.dev OJA_URL=https://oja-production.openarbiter.workers.dev SHOP_DIST=dist/tundolari-production OJA_DIST=dist/oja-production BROWSERS=chromium python3 sites/tundolari/tests/interop_check.py` | 13 PASS, X5b "KNOWN GAP", `INTEROP CHECK OK` |
| I3 | as I2, with `BROWSERS=firefox` | the same |
| I4 | as I0 | the same version |

**Stop if** any case fails, a header differs, or I4 shows another version. One repeat is allowed after a network failure, keeping both outputs. Save each step with `scripts/save-output.mjs`. Not between 01:55 and 02:10 UTC.
