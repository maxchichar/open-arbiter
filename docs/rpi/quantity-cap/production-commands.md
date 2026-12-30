# Production: the quantity cap (draft, waiting for approval; to be done before 7 Jan 2027)

**Starts only** when the [staging list](staging-commands.md) has passed and you say so. **From:** the same `D`. One deploy, for the reason given there. **No deal is made on production.**

**Names:** as on staging, with `A=https://open-arbiter-production.openarbiter.workers.dev` and `K=~/.config/open-arbiter/production`.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| P0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; staging's `/health` | read | `D`, clean; staging runs `D` |
| P1 | `$A/health`; save `$A/` and `$A/v1/catalog`; full verify; the deployments list | read | Worker `67af4037-f441-4344-97d2-7867b31667ac` at `fc8ad6b`, the undo target; `ok`, event count `n` |
| P2 | `npm run deploy:arbiter -- production --dry-run` | read | as T2, with production's bindings |
| **P3** | `npm run deploy:arbiter -- production --confirm-production` | **changes state**: production's arbiter | record the version |
| P4 | as T4, on production. **At least 60 s after P3** | read | as T4; key `b737437804620e87` |
| P5 | as T5, on production. Only after P4 has shown the cap: without it, this would be a real bid | refused, so nothing is written | as T5 |
| P6 | full verify; `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_teq9yHBcimqPq7mr=2:USD:42.24 rct_LkBAHAAlSPlyU8uZ=2:USDC:11.84 rct_-9veHsIx_WD1Twxx=2:NGN:45600` | read | `ok`, still `n` events unless somebody dealt meanwhile; four valid |

**Undo** (only after a failed check, with your approval): in `arbiter/`, `npx wrangler rollback 67af4037-f441-4344-97d2-7867b31667ac --env production -m "undo P3" -y`.

**Rules:** as on staging. After P6 the README section "Use OpenArbiter from your agent" may go live, once you have reviewed it.
