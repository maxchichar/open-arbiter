# Staging: migration 0005 and the arbiter deploy (mechanism 4.0.0): command list (not run; needs approval)

Tier: critical (a hosted database migration and an arbiter deploy that changes the signed mechanism). Staging only. Nothing here touches production, Oja's deployment, the storefront or the seed.

## What is true now (read 24 Dec 2026, public `/health`)

- **Staging arbiter:**
  - commit `b72389a71434073cc2d4107533b09e4969e0f6f9`, Worker version `e5974407-774f-4b3a-b47e-09f097f1c898`;
  - mechanism 3.0.0;
  - migrations up to `0004_seller_keys.sql`.

  This version is the rollback target.
- **Production arbiter:** `v0.1` = `0f1219e`, Worker `eb4b561f-48f9-4936-8cfd-f5c5967790ac`. Not in this list.
- **What `main` carries since `b72389a`:** mechanism 4.0.0 (slice 1) and migration 0005 (slice 2). The new Worker requires 0005, so it refuses writes until 0005 is applied. Hence the order: migrate, then deploy (ADR 0005).
- **Old-release check:**
  - `node arbiter/scripts/m2-check.mjs --ref b72389a` passes locally (`evidence/mc-staging-prep-m2-b72389a.txt`, 260 of 260);
  - three of that commit's own-tree tests are skipped by exact name (`arbiter/scripts/m2-own-tree.mjs`);
  - each skipped test is replaced by one that runs `b72389a`'s real code on a 0005 database (`arbiter/test/m2/rollback-0005.test.mjs`);
  - `npm run test:m2` now checks both rollback targets by default.
- **Why NGN deals stay the same:**
  - 4.0.0 prices NGN exactly as 3.0.0 does (20,000 markets against the frozen 3.0.0 oracle);
  - the staging floors are the committed fixtures and haven't changed since S1.5 V5.
- **Baseline for the browser check** (`docs/rpi/sprint-1/evidence/s1.5-browser-staging.txt` and `s1.7-browser-staging.txt`):
  - manual offers: Zuvaleko Grains ₦94,400 (list ₦100,000), Tundolari Foodstuff ₦96,000 (list ₦108,000);
  - agent offers: Tundolari Foodstuff ₦166,400, Okapemi Provisions ₦169,600.
- **Oja staging needs no redeploy.** It pins neither the mechanism nor its version. A 4.0.0 receipt verifies by its signature under the same pinned key, and Oja ignores the new `currency` field on offers.

## Conventions

- **Start:** clean `main` at the merge commit `C` of the PR that adds this list, with CI green.
- **Names:**
  - `A=https://open-arbiter-staging.openarbiter.workers.dev`
  - `O=https://oja-staging.openarbiter.workers.dev`
  - `K=~/.config/open-arbiter/staging`
  - `E=docs/rpi/multi-currency/evidence/staging-0005`
- **Evidence:** every step is saved, unfiltered, by `node scripts/save-output.mjs $E/<step>.txt -- …`, except M2b. That step's wrangler output names the account's author, so only its version id and percentage are written down, by hand, in `$E/summary.md`.
- **Account id:** `CLOUDFLARE_ACCOUNT_ID` is set in the shell from the owner's local file. It is never printed, passed as an argument or saved.
- **Admin token:** read from `$K/admin-token` into a header through `bash -c` and `<(…)`. Never an argument, URL or evidence.
- **Timing:** don't run M5 or M8 between 01:55 and 02:10 UTC, when the checkpoint cron runs.

| # | Command | Effect | Expected |
| --- | --- | --- | --- |
| M0 | `git rev-parse HEAD origin/main`, `git status --porcelain`, `gh run list --commit $C --workflow ci` | read | same sha `C`, clean, ci success |
| M1 | `node arbiter/scripts/m2-check.mjs --ref b72389a71434073cc2d4107533b09e4969e0f6f9` | local | `b72389a…: PASS`, with the three `skipped (own tree)` lines and exit 0. On FAIL, stop: nothing has changed. |
| M2 | `curl -sS $A/health` | read | `ok: true`; `version.git` = `b72389a…`, `version.worker` = `e5974407-…`, mechanism 3.0.0; migrations `latest` = `applied` = `0004_seller_keys.sql`; record `key.kid` |
| M2b | `(cd arbiter && npx wrangler deployments list --env staging)` (not saved) | read | the newest deployment is `e5974407-…` at 100%: the rollback target. Record it in `summary.md`. |
| M3 | `curl -sS -H "Origin: https://example.com" $A/v1/catalog`, paged with `?after=<next>` until `next` is null; `curl -sS -H "Origin: https://example.com" $A/v1/audit/checkpoint` | read | 3 sellers, 8 items, every item `currency: "NGN"`; checkpoint `status: ok`. Record `last_seq`. |
| M4 | `bash -c 'curl -sS -H @<(printf "authorization: Bearer %s\n" "$(cat $K/admin-token)") "$A/v1/audit/verify?full=1"'`, paged with `after=<next>` until `done` | read | `ok: true`, `done: true`: the chain before the change |
| M5a | `npm run migrate:arbiter -- staging --dry-run` | read: takes and records a Time Travel bookmark, runs `premigrate-check` | a bookmark id appended to `$K/bookmarks.log`; `premigrate-check: no findings`; nothing applied |
| **M5** | `npm run migrate:arbiter -- staging` | **changes state:** a new bookmark first, then applies `0005_currency.sql` (columns and triggers; no row changes) | the bookmark is recorded, the check is clean, `0005_currency.sql` is applied, exit 0 |
| M6 | `(cd arbiter && npx wrangler d1 migrations list open-arbiter-staging --env staging --remote)`; M2 again | read | no migrations to apply. The old Worker on the new schema: `ok: true`, `latest` `0004_seller_keys.sql`, `applied` `0005_currency.sql`, `schema: ok` (what `rollback-0005` tests). |
| M7 | `npm run deploy:arbiter -- staging --dry-run` | local build | the build succeeds, with `ARBITER_VERIFY_KEYS` from `sites/oja/environments.json` staging |
| **M8** | `npm run deploy:arbiter -- staging` | **changes state:** the staging arbiter runs `C` (mechanism 4.0.0), as a full deploy with no split traffic (M3, `ci-guards m3`) | `Current Version ID: <new>`, exit 0. It may be repeated as-is. |
| M9 | M2 again | read | `ok: true`; `version.git` = `C`, `version.worker` = `<new>`, mechanism 4.0.0; `latest` = `applied` = `0005_currency.sql`; `key.kid` = M2's (the pinned staging kid); `schema: ok` |
| M10 | M4 again; then `curl -sS -H "Origin: https://example.com" $A/v1/audit/checkpoint` | read | full verify `ok: true`, `done: true`, events from M4 included (no write so far); checkpoint `ok` |
| M11 | `npm run build:oja -- staging` (local `dist/oja-staging`); start `sites/oja/tests/fake-llm.mjs` on 8799; `OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` (no directory: no screenshots) | read, plus two simulated deals on staging (scripted model) | `BROWSER CHECK OK`, 0 CSP violations. The offers equal the baseline above: manual ₦94,400 and ₦96,000, agent ₦166,400 and ₦169,600. Both receipts show "Signature verified". |
| M12 | `curl -sS $A/v1/receipts/<each M11 receipt id>`; M4 again | read | each has `receipt.mechanism.version` 4.0.0 (with the currency table), `receipt.currency` NGN, and `key_id` = M2's `key.kid`; full verify `ok: true`, `done: true`, now including M11's events |
| M13 | `gh workflow run conformance.yml --ref main`, then `gh run watch <id> --exit-status` | read (GitHub runner) | PASS: staging Oja "2 agents: oja_steward, oja_dealer", production 1 agent (unchanged) |

## Stop and retry rules

- Stop at the first failed step and report it with its error text (R6).
- **M5 is the only database write here. Before any retry, check what happened:**
  1. Run M6's `migrations list`.
     - Nothing pending: 0005 is applied. Don't retry; go on to M6.
     - 0005 pending: go to step 2.
  2. Read the schema: `(cd arbiter && npx wrangler d1 execute open-arbiter-staging --env staging --remote --command "SELECT COUNT(*) AS n FROM pragma_table_info('mandates') WHERE name = 'currency'")`.
     - `n` = 0: 0005 was not applied (D1 applies a migration as one unit). Rerun M5, which takes its own new bookmark.
     - `n` = 1 while 0005 is still pending: stop and report.
- **If M5 fails on `currency_unknown_listing`:** nothing was applied. Stop. M3 or M5a should already have shown the listing.
- **M8** may be repeated as-is.
- **If M9 says `migrations_pending`:** never roll the Worker back for that (runbook, after a deploy). Check M6, then stop and report.
- **If M11's offers differ from the baseline:** stop and report. Don't roll back without approval (below).

## Rollback path (runbook R3a; separate approval at the time, except U0)

0005 is expand-only. A rollback leaves the database as it is, and `b72389a` runs on it (`rollback-0005`: its NGN deals are unchanged; the database refuses its cross-currency offer and its NGN-defaulting upsert of a non-NGN listing).

| # | Command | Effect | Expected |
| --- | --- | --- | --- |
| U0 | M3's catalogue read | read | Which listings are not NGN. After this list there are none (it seeds nothing), so U1 and U2 have nothing to do; record that. |
| U1 | For each non-NGN listing, its seller's `PUT $A/v1/listings` with `stock: 0` and the same currency (the seller key from `$K/seed-keys.json`, in a header) | **changes state:** a `LISTING_SEALED` event each | stock 0, currency unchanged |
| U2 | Wait 15 minutes, the offer lifetime, after U1 | none | no non-NGN offer is still open to accept |
| **U3** | `(cd arbiter && npx wrangler rollback e5974407-774f-4b3a-b47e-09f097f1c898 --env staging -m "roll back 0005 deploy" -y)` | **changes state:** staging runs `b72389a` again | then M2: `version.worker` `e5974407-…`, mechanism 3.0.0, `latest` 0004 and `applied` 0005, `ok: true`; then M4: `ok`, `done` |

- **Database restore:** to M5's bookmark (R7). It needs its own approval and loses everything written after the bookmark, M11's deals included. The schema step in R7 applies: deploy the Worker for the bookmark's level first (`b72389a`, already done by U3), then restore.

## Not in this list

- The demo listings in USD and USDC (slice 3, local first; their seed is a later list).
- Oja's and the storefront's redeploys.
- Anything on production. Production has its own list later, needs A-approval, and its rollback target is `v0.1` (`0f1219e`, Worker `eb4b561f-…`).
