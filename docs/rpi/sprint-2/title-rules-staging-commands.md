# Staging: the arbiter's plain-text rule for titles and units (run and passed, 25 Dec 2026)

**Result:** approved by the owner and run 12:31 to 12:35 UTC from `C` = `eb4fec758dc35c2b33754c0843fe27db3c50a30e`. Every step as expected; no undo. Staging runs Worker `fe206787-ac19-4df0-a748-19d6402778f2`. `n` = 174, then 190. Before R0, every stored title and unit on staging and production was checked against the rule: all 20 pass.

**One retry:** the first R5 stopped before uploading, because wrangler couldn't reach Cloudflare's sign-in server (`R5-attempt1.txt`). `/health` still showed the old Worker, so R5 was repeated as listed. Evidence: `evidence/title-rules-staging-2026-12-25/`.

**What ships:** the arbiter (Worker `open-arbiter-staging`) only. **What doesn't:** no migration, seed, listing, secret, key or KV change; no Oja or storefront deploy; nothing on production.

**From:** `C`, the head of `main` after this slice's PR is merged, with CI green. If other approved slices are merged first, the list is updated and shown again.

**Names:** `A=https://open-arbiter-staging.openarbiter.workers.dev`, `K=~/.config/open-arbiter/staging`, `E=~/oa-evidence/staging-titles`. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| R0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <C> --workflow ci` | read | HEAD = origin/main = `C`, clean, CI success. Else stop |
| R1 | `curl -sS $A/health` | read | Worker `9fe4a278-80a2-48c3-ac15-56fd831b164c`, git `305ab87…`, 4.0.0, 0005/0005, kid `07b28474641bdfb3` |
| R2 | the catalogue; full verify; checkpoint | read | 10 items, all plain text; `ok`, `done`. Record the event count `n` |
| R3 | `node arbiter/scripts/title-rule-check.mjs $A $K/seed-keys.json` | sends 5 listings that every version refuses; writes nothing | exit **1**, "NOT IN FORCE": the baseline |
| R4 | `npm run deploy:arbiter -- staging --dry-run` | read | builds; the same bindings as before |
| **R5** | `npm run deploy:arbiter -- staging` | **changes state**: staging arbiter | record the version. May be repeated as is |
| R6 | `curl -sS $A/health` | read | git = `C`, 4.0.0, 0005/0005, the same kid, `schema: ok`. Else undo |
| R7 | the R3 command again | as R3 | exit **0**, "TITLE RULE IN FORCE" |
| R8 | the catalogue; full verify | read | the same 10 items as R2; `ok`, `done`, still `n` events |
| R9 | `browser_check.py` with `OJA_URL` and `OJA_DIST` for staging (scripted model, no screenshots) | **changes state**: four simulated deals | every receipt valid; 0 CSP violations |
| R10 | full verify | read | `ok`, `done`, `n` + 16 |

**Stop** at the first unexpected result. A read that fails on the network may be repeated; both outputs are kept. Not between 01:55 and 02:10 UTC.

**Undo** (only after a failed check): `(cd arbiter && npx wrangler rollback 9fe4a278-80a2-48c3-ac15-56fd831b164c --env staging -m "undo title rule" -y)`, then R6 shows git `305ab87…`.
