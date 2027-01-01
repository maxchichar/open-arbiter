# Production: ten units per bid, five bids per item a day (draft, waiting for approval; to be done before 7 Jan 2027)

**Replaced on 30 Dec 2026** by [one list](../combined-rollout/production-commands.md) for the arbiter's page, the caps and Oja's text. Don't run this one.

**Starts only** when the [staging list](staging-commands.md) has passed and you say so. **From:** the same `D`. The arbiter goes out in one deploy, for the reason given there. Then Oja in the usual two (runbook R8), because its build tells the assistant the daily cap: only `js/config.js` differs from what is live, 5 instead of 20. The storefront stays. **No deal is made on production.**

Between P3 and P9 Oja's assistant still says 20 while the arbiter allows 5. Nothing breaks: a sixth bid gets Oja's usual sentence about the day's limit.

**Names:** as on staging, with `A=https://open-arbiter-production.openarbiter.workers.dev` and `K=~/.config/open-arbiter/production` and `O=https://oja-production.openarbiter.workers.dev`.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| P0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; staging's `/health` | read | `D`, clean; staging runs `D` |
| P1 | `$A/health`; save `$A/` and `$A/v1/catalog`; `$O/`, `$O/vendor`; full verify; the deployments lists of the arbiter and of Oja | read | Worker `67af4037-f441-4344-97d2-7867b31667ac` at `fc8ad6b` and Oja `66542367…`, the undo targets; `ok`, event count `n` |
| P2 | `npm run deploy:arbiter -- production --dry-run`; `npm run deploy:oja -- production --files --dry-run` | read | as T2, with production's bindings and `MANDATES_PER_ITEM_PER_DAY ("5")`; Oja's new folder is `/v/7dec51783a811e38/` |
| **P3** | `npm run deploy:arbiter -- production --confirm-production` | **changes state**: production's arbiter | record the version |
| P4 | as T4, on production. **At least 60 s after P3** | read | as T4; `negotiations_per_item_per_day` 5; key `b737437804620e87` |
| P5 | as T5, on production. Only after P4 has shown the cap: without it, this would be a real bid | refused, so nothing is written | as T5 |
| **P6** | `npm run deploy:oja -- production --confirm-production --files` | **changes state**: Oja's old pages with the new files | record the version |
| P7 | `node scripts/check-served.mjs oja production`; P1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-production/_headers`. **At least 60 s after P6** | read | every file as built; both pages the same; no finding |
| **P8** | together, the watch in the background and without a time limit: `node scripts/check-served.mjs oja production --watch`, and 5 s later `npm run deploy:oja -- production --confirm-production` | **changes state**: Oja's new pages | record the version; no file missing or of another version |
| P9 | as P7, without comparing the pages; the served page's `js/config.js`; and in a browser on `$O`, what the assistant reads (`website_get_market_state`) | read. **At least 60 s after P8** | as P7; `NEGOTIATIONS_PER_ITEM_PER_DAY = 5`; "at most 5 times per item per day" |
| P10 | full verify; `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_teq9yHBcimqPq7mr=2:USD:42.24 rct_LkBAHAAlSPlyU8uZ=2:USDC:11.84 rct_-9veHsIx_WD1Twxx=2:NGN:45600` | read | `ok`, still `n` events unless somebody dealt meanwhile; four valid |

**Undo** (only after a failed check, with your approval): in `arbiter/`, `npx wrangler rollback 67af4037-f441-4344-97d2-7867b31667ac --env production -m "undo P3" -y`. For Oja, in `sites/oja/`: after P6 back to P1's version, after P8 back to P6's, never past it in one go.

**Rules:** as on staging. After P10 the README section "Use OpenArbiter from your agent" may go live, once you have reviewed it.
