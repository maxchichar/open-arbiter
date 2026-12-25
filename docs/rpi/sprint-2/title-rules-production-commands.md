# Production: the arbiter's plain-text rule for titles and units (NOT run; needs the owner's separate approval)

**Only after** the staging list passed and you approve this one. It is shown again with the final commit before it runs.

**What ships:** the arbiter (Worker `open-arbiter-production`) only. **What doesn't:** no migration, seed, listing, secret, key or KV change; no Oja or storefront deploy; **no deal on production**.

**From:** `C`, the commit staging runs and was checked with. **Names:** `A=https://open-arbiter-production.openarbiter.workers.dev`, `K=~/.config/open-arbiter/production`, `E=~/oa-evidence/production-titles`.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| W0 | as R0; staging's `/health` | read | clean, CI success, staging runs `C`. Else stop |
| W1 | `curl -sS $A/health` | read | Worker `4f4c8fb8-6668-413b-8801-cb7d8581f61e`, git `f4049b1…`, 4.0.0, 0005/0005, kid `b737437804620e87` |
| W2 | the catalogue; full verify; checkpoint | read | 10 items, all plain text; `ok`, `done`. Record the event count `n` |
| W3 | `node arbiter/scripts/title-rule-check.mjs $A $K/seed-keys.json` | sends 5 listings that every version refuses; writes nothing | exit **1**, "NOT IN FORCE" |
| W4 | `npm run deploy:arbiter -- production --confirm-production --dry-run` | read | builds; the same bindings as before |
| **W5** | `npm run deploy:arbiter -- production --confirm-production` | **changes state**: production arbiter | record the version |
| W6 | `curl -sS $A/health` | read | git = `C`, 4.0.0, 0005/0005, the same kid, `schema: ok`. Else undo |
| W7 | the W3 command again | as W3 | exit **0**, "TITLE RULE IN FORCE" |
| W8 | the catalogue; full verify; `check-receipts.mjs production` on the six receipts of 24 Dec | read | the same 10 items; `ok`, `done`, still `n` events unless a visitor dealt meanwhile; six valid |

**Stop** at the first unexpected result. Not between 01:55 and 02:10 UTC.

**Undo** (only after a failed check, with your approval): `(cd arbiter && npx wrangler rollback 4f4c8fb8-6668-413b-8801-cb7d8581f61e --env production -m "undo title rule" -y)`, then W6 shows git `f4049b1…`.
