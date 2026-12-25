# Production: the arbiter's plain-text rule for titles and units (run and passed, 25 Dec 2026)

**Result:** approved by the owner and run 12:52 to 12:54 UTC. Every step as expected, no retry, no undo. Production runs Worker `af3841d8-5bea-4c60-a3e9-3661e69ae789`, git `eb4fec7`. `n` = 38 before and after, with the same chain head. Evidence: `evidence/title-rules-production-2026-12-25/`.

**Why W3 could write nothing:** each probe has a floor above its ask, which `f4049b1` refuses in `checkListing`, before the write. All five were first run against that exact code on a local database: one read each (the seller's key), 0 writes, and a valid listing as a control did write (`pre-W3-local-f4049b1.txt`).

**Staging passed** on 25 Dec 2026, from the same commit (`title-rules-staging-commands.md`, `evidence/title-rules-staging-2026-12-25/`).

**What ships:** the arbiter (Worker `open-arbiter-production`) only: 28 added lines in `arbiter/src` (`plain-text.js` and its call in `core.js`), nothing else since `v0.2`. **What doesn't:** no migration, seed, listing, secret, key or KV change; no Oja or storefront deploy; **no deal on production**.

**From:** `C` = `eb4fec758dc35c2b33754c0843fe27db3c50a30e`, the commit staging runs and was checked with. `main` stays at `C` (no merges) from W0 to W8.

**Names:** `A=https://open-arbiter-production.openarbiter.workers.dev`, `K=~/.config/open-arbiter/production`, `E=~/oa-evidence/production-titles`. Each step is saved; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| W0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <C> --workflow ci`; staging's `/health` | read | HEAD = origin/main = `C`, clean, CI success; staging runs `C`. Else stop |
| W1 | `curl -sS $A/health` | read | Worker `4f4c8fb8-6668-413b-8801-cb7d8581f61e`, git `f4049b1…`, 4.0.0, 0005/0005, kid `b737437804620e87` |
| W2 | the catalogue; full verify; checkpoint | read | 10 items, and every title and unit passes the rule (as on 25 Dec, `P-production.txt`); `ok`, `done`. Record the event count `n` (38 on 25 Dec) |
| W3 | `node arbiter/scripts/title-rule-check.mjs $A $K/seed-keys.json` | sends 5 listings that every version refuses; writes nothing | exit **1**, "NOT IN FORCE" |
| W4 | `npm run deploy:arbiter -- production --dry-run` | read | builds; the same bindings as before |
| **W5** | `npm run deploy:arbiter -- production --confirm-production` | **changes state**: production arbiter | record the version. If it fails on the network, repeat only after `/health` still shows W1's version |
| W6 | `curl -sS $A/health` | read | git = `C`, 4.0.0, 0005/0005, the same kid, `schema: ok`. Else undo |
| W7 | the W3 command again | as W3 | exit **0**, "TITLE RULE IN FORCE" |
| W8 | the catalogue; full verify; `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_xmZns5fu-GWyczeM=1:NGN:160000 rct_VbApD2IV1acdoED_=2:NGN:91200 rct_teq9yHBcimqPq7mr=2:USD:42.24 rct_LkBAHAAlSPlyU8uZ=2:USDC:11.84 rct_KF7Qt8z4X2JKeTrT=2:NGN:160000` | read | the same 10 items; `ok`, `done`, still `n` events unless a visitor dealt meanwhile; six valid |

**Stop** at the first unexpected result. A read that fails on the network may be repeated; both outputs are kept. Not between 01:55 and 02:10 UTC.

**Undo** (only after a failed check, with your approval): `(cd arbiter && npx wrangler rollback 4f4c8fb8-6668-413b-8801-cb7d8581f61e --env production -m "undo title rule" -y)`, then W6 shows git `f4049b1…`.
