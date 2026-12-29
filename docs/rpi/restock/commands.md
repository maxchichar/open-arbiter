# Restock: 200 of every demo listing, stock only (draft, waits for the owner's approval; nothing has been run)

Tier: critical (it writes to production's market). Request: owner, 29 Dec 2026: "stock only, e.g. 200 per item, seed with --expect-unchanged otherwise".

**From:** `D` = the head of `main` once this pull request is merged. No deploy, no migration, no new secret.

## What it does

`arbiter/scripts/restock.mjs` has each demo seller read its own listings with its own key and write them back with the stock at 200. There are 10 listings of 3 sellers.

- **Nothing else changes:** no price, sealed limit, title, currency or delivery time. Before the first write, every listing must be exactly as in `demo-catalog.json`, or nothing is written. After the last one all are read again and compared, sealed limits included.
- **Nothing sealed is printed:** no limit, no key, and of a refusal only its status and code.
- **It leaves a trace, as it should:** one `LISTING_SEALED` record in the audit log per listing written, so at most 10.

**Why not `seed.mjs --expect-unchanged`:** the seed never puts sold stock back, on purpose, and with that flag it complains only after it has written. The restock script makes the same comparison before it writes anything.

**Tested here:** six tests, red first ([red](red.txt), [green](green.txt)), with random sealed limits as on production; the script broken in 13 ways, each noticed ([list](controls.txt)). Also run against a real Worker on this machine: a dry run, then 10 written, then 0 ([output](local.txt)). Not yet run against a hosted arbiter: staging comes first.

## Steps

`A=https://open-arbiter-staging.openarbiter.workers.dev`, `P=https://open-arbiter-production.openarbiter.workers.dev`, `K=~/.config/open-arbiter`, `E=~/oa-evidence/restock`. Each step is saved with `save-output.mjs`. The two steps in **bold** change data.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| R0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; CI of `D` | read | `D`, clean, green |
| R1 | staging: `curl $A/health`; save `$A/v1/catalog`; full verify; `SEED_KEYS_OUT=$K/staging/seed-keys.json node arbiter/scripts/restock.mjs $A --stock 200 --dry-run` | read, with the demo sellers' own keys | healthy; `ok`, the event count `n`; 10 listings with their stock today, "0 written (dry run)" |
| **R2** | the same without `--dry-run` | **changes data: staging's stock** | "10 listings, `w` written; only stock changed", `w` as many as R1 said |
| R3 | the same again; `$A/v1/catalog`, compared with R1's; full verify | read (it has nothing to write) | "0 written"; the same prices, sellers and delivery times (an item that was sold out is in stock again); `ok`, `n + w` events |
| R4 | production: as R1, with `$P` and `$K/production/seed-keys.json` | read, with the demo sellers' own keys | as R1. On 29 Dec there were 38 events |
| **R5** | the same without `--dry-run` | **changes data: production's stock** | as R2 |
| R6 | as R3, on production; `node scripts/check-receipts.mjs production` with the six receipts of G21 | read | as R3; six valid |

**If R2 or R5 stops halfway:** what was written stays, and each listing is written whole or not at all. Report first. Running it again writes only what is missing.

**Undo:** none is needed for more stock. The numbers from before are in R1's and R4's output, should you want them back; that would be a step of its own, with your approval.

**Not between 01:55 and 02:10 UTC** (the daily checkpoint). Any step not listed here is named before it is run.
