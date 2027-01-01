# Staging: the quantity cap (draft, waiting for approval)

**Replaced on 30 Dec 2026** by one run together with the arbiter's new page: [what was done](../combined-rollout/staging-results.md).

**From:** `D` = the head of `main` after this pull request is merged with your approval and green CI. Only the arbiter is deployed. No migration, secret, key, listing or KV change.

**One deploy instead of two (differs from runbook R8).** The two steps exist so that an old and a new page never mix. The arbiter's page doesn't change here: its folder is `/ui/v/5436a201222f58ce/` live and in the build (dry run, 30 Dec). T2 checks that again; if the folder differs, stop.

**Names:** `A=https://open-arbiter-staging.openarbiter.workers.dev`, `K=~/.config/open-arbiter/staging`, `E=~/oa-evidence/quantity-cap`. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. Steps in **bold** change state.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| T0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; CI of `D`; `npm ci`; `npx wrangler --version` | read; installs packages here | `D`, clean, green; wrangler 4.172.1 |
| T1 | `$A/health`; save `$A/` and `$A/v1/catalog`; full verify; `npx wrangler deployments list --env staging` in `arbiter/`; `SEED_KEYS_OUT=$K/seed-keys.json node arbiter/scripts/restock.mjs $A --stock 200 --dry-run` | read, with the demo sellers' own keys | Worker `414f8938-515a-4b37-a21e-698f69c7b7f3` at `8fae1a1`, the undo target; `ok`, event count `n`; palm oil's stock `p`, at least 10 |
| T2 | `npm run deploy:arbiter -- staging --dry-run` | read | `/ui/v/5436a201222f58ce/`; the bindings as before plus `MAX_QUANTITY_PER_MANDATE ("10")` |
| **T3** | `npm run deploy:arbiter -- staging` | **changes state**: staging's arbiter | record the version |
| T4 | `$A/health`; `$A/`; `node scripts/check-served.mjs arbiter staging`; `node scripts/check-headers.mjs $A dist/arbiter-staging/_headers --site arbiter`. **At least 60 s after T3** | read | git = `D`; `max_quantity_per_negotiation` 10; every file as built; no finding |
| T5 | a bid for 11 kegs: `curl -sS -w '%{http_code}' $A/v1/mandates -H 'content-type: application/json' -d '{"sku":"palm-oil-25l","quantity":11,"max_total_cents":63800000,"deliver_within_hours":24}'`; the same over `/mcp`; full verify | refused, so nothing is written | 422 `quantity_over_limit`, `max_quantity` 10; over MCP `isError`; still `n` events |
| **T6** | the same bid for 10 kegs (`max_total_cents` 58000000), then resolve and accept with its token, which is not saved | **changes data**: one simulated deal | 201; one offer; a receipt for 10 |
| T7 | full verify; `node scripts/check-receipts.mjs staging <T6's receipt>`; the restock dry run | read | `ok`, `n + 4` events unless somebody dealt meanwhile; valid; palm oil at `p - 10` |

**Undo** (only after a failed check, with your approval): in `arbiter/`, `npx wrangler rollback <T1's version> --env staging -m "undo T3" -y`. The database is the same before and after.

**Rules:** stop at the first unexpected result and report. A deploy that fails on the network is repeated only after `/health` still shows T1's version. Not between 01:55 and 02:10 UTC. Any step not listed is named before it is run.
