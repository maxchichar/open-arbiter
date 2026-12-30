# Production: the arbiter's public page (draft for approval, only after staging passed)

**Replaced on 26 Dec 2026, never run:** the arbiter's page now ships with the two sites, in [`../design-overhaul/production-commands.md`](../design-overhaul/production-commands.md).

**What ships:** the arbiter (Worker `open-arbiter-production`) only: the page at its root, its files under `/ui/`, and `retired_at` in the published key set for a current key that has one (production's has none, so that answer stays the same). **What doesn't:** no migration, seed, listing, secret, key or KV change; no Oja or storefront deploy; **no deal on production**.

**From:** `C`, the commit that staging runs and was checked with. `main` stays at `C` (no merges) from Z0 to Z10.

**Names:** `A=https://open-arbiter-production.openarbiter.workers.dev`, `E=~/oa-evidence/production-page`. Saved and guarded as on staging.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| Z0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <C> --workflow ci`; staging's `/health` | read | HEAD = origin/main = `C`, clean, CI success; staging runs `C`. Else stop |
| Z1 | `curl -sS $A/health` | read | Worker `af3841d8-5bea-4c60-a3e9-3661e69ae789`, git `eb4fec7…`, 4.0.0, 0005/0005, kid `b737437804620e87` |
| Z2 | save `$A/`, `$A/.well-known/jwks.json` and `$A/v1/catalog`; full verify; checkpoint | read | JSON; the pinned key; 10 items; `ok`, `done`. Record the event count `n` (38 on 25 Dec) |
| Z3 | `npm run deploy:arbiter -- production --dry-run` | read | builds; the bindings as before plus `ASSETS` |
| **Z4** | `npm run deploy:arbiter -- production --confirm-production` | **changes state**: production arbiter | record the version. If it fails on the network, repeat only after `/health` still shows Z1's version |
| Z5 | `curl -sS $A/health` | read | git = `C`, 4.0.0, 0005/0005, the same kid, `schema: ok`. Else undo |
| Z6 | the three files of Z2 again, compared with `cmp` | read | all three byte for byte the same. Else undo |
| Z7 | `node scripts/check-headers.mjs $A arbiter/public/_headers --site arbiter` | read | every rule served; sources not served |
| Z8 | `BROWSERS=chromium PAGE_LIVE=production ARBITER_URL=$A RECEIPTS="rct_VJXtQOeDgBoOXDVB rct_teq9yHBcimqPq7mr rct_LkBAHAAlSPlyU8uZ" python3 arbiter/test/page_check.py` | read (`GET` only) | 9 of 9 |
| Z9 | the same with `BROWSERS=firefox`, at least 60 s later | read | 9 of 9 |
| Z10 | full verify; `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_xmZns5fu-GWyczeM=1:NGN:160000 rct_VbApD2IV1acdoED_=2:NGN:91200 rct_teq9yHBcimqPq7mr=2:USD:42.24 rct_LkBAHAAlSPlyU8uZ=2:USDC:11.84 rct_KF7Qt8z4X2JKeTrT=2:NGN:160000` | read | `ok`, `done`, still `n` events unless a visitor dealt meanwhile; six valid |

**Stop** at the first unexpected result. A read that fails on the network may be repeated; both outputs are kept. Not between 01:55 and 02:10 UTC. Any step not listed here is named before it is run, even a read.

**Undo** (only after a failed check, with your approval): `(cd arbiter && npx wrangler rollback af3841d8-5bea-4c60-a3e9-3661e69ae789 --env production -m "undo public page" -y)`, then Z5 shows git `eb4fec7…`.
