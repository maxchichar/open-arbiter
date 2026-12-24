# Production, end of Sprint 1 (approved as A4 and run on 24 Dec 2026)

**Run from `f4049b1`: Q0 to Q27 done, every step as expected, nothing rolled back.** Results: `evidence/production-2026-12-24/summary.md`. Q28 and Q29 follow after the 02:00 UTC checkpoint of 25 Dec. The text below is the list as approved, plus the owner's Q21b and two corrections found in the run (Q21, Q27).

This list brings production to what staging runs now. It replaces `production-oja-redeploy-commands.md` (R0 to R10) and this file's earlier version, which shipped no arbiter.

**What ships, in this order:**

| | What | Changes |
| --- | --- | --- |
| 1 | **Oja** (Worker `oja-production`) | the two-agent network (#20), the bridge hardening (#21), the runtime at `4eff5fc` (#25), multi-currency (#38), refusal messages (#40), receipts read by version (#43), the assistant told the real daily cap (#45), and `bridge_callers` set to exactly `https://tundolari-foodstuff.pages.dev` (#46) |
| 2 | **Migration `0005_currency.sql`** (D1 `open-arbiter-production`) | currency columns and triggers; no row changes; behind the bookmark gate |
| 3 | **The arbiter** (Worker `open-arbiter-production`) | mechanism 4.0.0, a currency per mandate and offer, version 2 receipts with `total_minor` (#43) |
| 4 | **The storefront's first deploy** (Pages project `tundolari-foodstuff`, branch `main`) | a new public site |
| 5 | **One seed run** | Tundolari's seller page becomes the storefront; Okapemi's two export listings: sesame USD 45.00 and shea butter USDC 12.50, both "(export price)" |

**Why this order:**
- **Oja before the arbiter** (owner, 24 Dec). Production's Oja today would show no amount for a version 2 receipt.
- **The migration before the arbiter** (ADR 0005). Arbiter 4.0.0 refuses writes until 0005 is applied.
- **The storefront before the seed**, so Oja never links to a seller page that isn't served.
- **The seed last**, because `v0.1` can't price a USD or USDC listing.

**What doesn't ship:**
- no secret, key or KV change, and no new Cloudflare resource (the Pages project exists, P0 to P3);
- no change to the 8 NGN listings or their floors;
- no Worker configuration change (both `wrangler.toml` files are the same as in `v0.1`);
- not P5.7.

**Rehearsed locally, 24 Dec** (`evidence/production-list-rehearsal.txt`; the real code of `v0.1` and of the receipt change, in memory, random floors): `v0.1` seeded with two deals (19 events), then 0005, the new arbiter, the Q22 seed and Q24's four deals. The seed counts and event counts below come out exactly. The NGN floors and offers are the same as on `v0.1`, and all six receipts pass the field check. Both production builds succeed with the prep PR's two addresses.

## Before the run

1. **Done, 24 Dec: the receipt change (#43) is merged and has passed on staging** (T0 to T15, `docs/rpi/receipt-minor/evidence/staging/summary.md`).
2. **Done, 24 Dec: #45 and #46 are merged.** #45: the assistant's daily cap comes from the arbiter's configuration. #46: production's two addresses, `"bridge_callers": ["https://tundolari-foodstuff.pages.dev"]` and `"oja_page": "https://oja-production.openarbiter.workers.dev/"`.
3. **Done, 24 Dec: Oja on staging from #46's merge commit `2c6d6aa`** passed (`docs/rpi/oja-daily-cap/evidence/staging/summary.md`). Staging's arbiter runs `305ab87`; `arbiter/src`, its migrations and its configuration are the same in both.
4. **Done, 24 Dec: #47 is merged** (`f4049b1`): the floor-leak test fix and this update. It had to come before Q29's tag. `test:m2` runs a tagged commit's own tests in every CI run from then on, and the old test fails by chance in 1.3% of runs.
5. **Done, 24 Dec: your A-approval of this list (A4).** `P`, the commit it deploys, is `main`'s head when the run starts. Q0 checks it, and the report names it. Nothing is merged to `main` from Q0 until the run ends: a merge moves the head and cancels CI on the commit before it. Runbook R3 also asks for your approval at the migration itself: that is the hold after Q8.
6. **Done, 24 Dec: you confirmed the key backup is current** (R1). This list makes no new key or token: the seed uses the three seller keys that are already backed up.

## Conventions

- `<oja>` = `https://oja-production.openarbiter.workers.dev`
- `<shop>` = `https://tundolari-foodstuff.pages.dev`
- `<arbiter>` = `https://open-arbiter-production.openarbiter.workers.dev`
- `K` = `~/.config/open-arbiter/production`
- `E` = `~/oa-evidence/production-s1`, outside the repo so the arbiter's version isn't labelled `-dirty`; copied to `docs/rpi/sprint-1/evidence/production-s1/` after Q26.
- `<aw>` = a clone of `agentic-web` at `4eff5fc`.
- **Evidence:** each step is saved unfiltered by `node scripts/save-output.mjs $E/<step>.txt -- …`, except the `deployments list` reads (their output names the account's author; ids only).
- **Secrets:** the admin token goes from its file into the environment or a header, never an argument, URL or evidence. `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. The seed prints no floor.
- **Network:** `NODE_OPTIONS=--network-family-autoselection-attempt-timeout=3000`, because this line often needs more than Node's 0.25 s per connection attempt.
- **Full verify** = `bash -c 'curl -sS -H @<(printf "authorization: Bearer %s\n" "$(cat $K/admin-token)") "<arbiter>/v1/audit/verify?full=1"'`, paged with `after` until `done`.
- **Not between 01:55 and 02:10 UTC** (the daily checkpoint).

**Production's two version 1 receipts**, checked at every stage: `rct_VJXtQOeDgBoOXDVB` (₦91,200) and `rct_xmZns5fu-GWyczeM` (₦160,000), both 3.0.0, key `b737437804620e87`.

## A. Before anything changes

| # | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| Q0 | `git fetch origin`; `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <P> --workflow ci --json conclusion,headSha` | read | HEAD = origin/main; that commit is `P`. Clean. CI on `P` is `success`; if a later merge cancelled it, rerun that run and wait |
| **Q0b** | "Same build as staging", below | read: builds locally, reads staging | staging serves Oja version `05c0745e-b85a-4c4f-901b-62be7a74fd4f` at 100%. `P`'s staging build equals what it serves: 63 `equal`, 0 `DIFFERS`, 0 `UNREAD`, and every header rule served. Between `P`'s two builds only `js/config.js`, `agent-manifest.json`, `_headers` and the build marker differ. So production gets what staging verified, with production's own addresses and keys |
| Q0c | `git diff --stat <the git commit in staging's /health> <P> -- arbiter/src arbiter/migrations arbiter/wrangler.toml package-lock.json` | read | empty: the arbiter is also what staging runs |
| Q1 | `npx wrangler deployments list --env production` in `sites/oja/` and in `arbiter/` | read | record `<oja-previous>`; the arbiter is `eb4b561f-48f9-4936-8cfd-f5c5967790ac`. These are the rollback targets |
| Q2 | `npx wrangler pages deployment list --project-name tundolari-foodstuff` | read | no deployment |
| Q3 | `curl -sS <arbiter>/health`; the catalogue; the checkpoint; full verify | read | git `0f1219e…` (`v0.1`), 3.0.0, 0004/0004, kid `b737437804620e87`; 8 items, all NGN, every `vendor_origin` `<oja>`; checkpoint `ok`; verify `ok`, `done`. Record the event count `n` (19 on 24 Dec) |
| Q3b | `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_xmZns5fu-GWyczeM=1:NGN:160000` | read | exit 0: the baseline |
| Q3c | `npm run test:m2` | local | `v0.1`'s own tests pass on a database migrated to 0005: the arbiter rollback is possible |

**Same build as staging (Q0b).** `UNREAD`, or a header check that stops on a network error, means a connection was lost: repeat the check. `DIFFERS` means stop.

```sh
(cd sites/oja && npx wrangler deployments list --env staging)   # the version only; not saved, it names the account's author
npm run build:oja -- staging && npm run build:oja -- production
(cd dist/oja-staging && find . -type f ! -name _headers ! -name .assetsignore ! -name .oja-build | sort) | xargs -P 6 -I{} sh -c '
  t=$(mktemp); if curl -sSL --compressed --fail --connect-timeout 8 --max-time 60 --retry 5 --retry-all-errors -o "$t" "https://oja-staging.openarbiter.workers.dev/{}"
  then cmp -s "$t" "dist/oja-staging/{}" && echo "equal {}" || echo "DIFFERS {}"; else echo "UNREAD {}"; fi; rm -f "$t"'
node scripts/check-headers.mjs https://oja-staging.openarbiter.workers.dev dist/oja-staging/_headers
diff -rq dist/oja-staging dist/oja-production
```

## B. Oja

| # | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| Q4 | `npm run deploy:oja -- production --confirm-production --dry-run` | read | config, manifest and `_headers` agree; `BRIDGE_CALLERS` is exactly `<shop>`; `NEGOTIATIONS_PER_ITEM_PER_DAY` is 20 |
| **Q5** | `npm run deploy:oja -- production --confirm-production` | **changes state**: public Oja | record the version. May be repeated as is |
| Q6 | served `js/config.js`, `js/money.js`, `js/market.js`, `oja_market.network.json` and `runtime/README.md` compared with `dist/oja-production` | read | all equal. Wait 30 s and repeat once, then stop; undo U1 |
| Q7 | `node scripts/check-headers.mjs <oja> dist/oja-production/_headers` | read | every rule served. Else undo U1 |
| **Q7b** | `VERIFY_ONLY=1 VERIFY_RECEIPTS=rct_VJXtQOeDgBoOXDVB,rct_xmZns5fu-GWyczeM OJA_URL=<oja> OJA_DIST=dist/oja-production python3 sites/oja/tests/browser_check.py` | read (no deal) | **the old receipts on the new Oja:** both "Valid: signed by the arbiter", ₦91,200 and ₦160,000, "(currency NGN, iso4217:NGN, 2 decimals)"; 0 CSP violations; "VERIFY ONLY OK". Else undo U1 |

## C. The migration, behind the bookmark gate

| # | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| Q8 | `npm run migrate:arbiter -- production --confirm-production --dry-run` | read: takes a Time Travel bookmark, runs `premigrate-check` | a bookmark id, also in `$K/bookmarks.log`; `premigrate-check: no findings`; "dry run: nothing applied" |
| **HOLD** | Report Q0 to Q8, with the bookmark id | none | **Wait for the owner's go** |
| **Q9** | `npm run migrate:arbiter -- production --confirm-production` | **changes state**: applies `0005_currency.sql` | it takes its own new bookmark first and applies nothing without one, or if the check has a finding. Then `0005_currency.sql` applied, exit 0. **Never repeat before Q10** |
| Q10 | `(cd arbiter && npx wrangler d1 migrations list open-arbiter-production --env production --remote)`; `curl -sS <arbiter>/health`; the catalogue | read | no migrations to apply. `v0.1` on the new schema: `ok`, `latest` 0004, `applied` 0005, `schema: ok`. The same 8 items |

## D. The arbiter

| # | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| Q11 | `npm run deploy:arbiter -- production --confirm-production --dry-run` | read | builds; bindings `AUDIT_ANCHOR`, `DB` (`open-arbiter-production`), `IP_RATE_LIMIT`, `CF_VERSION_METADATA` and the variables, `ENVIRONMENT` "production" |
| **Q12** | `npm run deploy:arbiter -- production --confirm-production`, from a clean tree | **changes state**: public arbiter | record the version. May be repeated as is |
| Q13 | `curl -sS <arbiter>/health` | read | git = `P` (no `-dirty`), 4.0.0, 0005/0005, kid `b737437804620e87`, `schema: ok`, `rate_limit: binding+instance`. Else undo U2 |
| Q14 | full verify; checkpoint; the catalogue | read | `ok`, `done`, still `n` events; checkpoint `ok`; the 8 items with the same values, now with `currency_decimals: 2` |
| Q14b | Q3b and Q7b again | read | the old receipts still verify, now with the new arbiter |

## E. The storefront

| # | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| Q15 | `npm run deploy:tundolari -- production --confirm-production --dry-run` | read: builds, prints the command | `wrangler pages deploy … --project-name tundolari-foodstuff --branch main`; Oja's production address throughout, no staging or local one |
| **Q16** | `npm run deploy:tundolari -- production --confirm-production` | **changes state**: the storefront's first deployment | exit 0. **Repeat only if Q17 shows no deployment** |
| Q17 | Q2 again | read | one deployment: Production, `main`, source `P`. Record its id; its per-deploy address is never published |
| Q18 | `curl -sS <shop>/js/config.js \| cmp - dist/tundolari-production/js/config.js`; `node scripts/check-headers.mjs <shop> dist/tundolari-production/_headers --site tundolari` | read | equal; every rule served; unpublished paths 404 |
| Q19 | `node <aw>/skills/agentify-website/scripts/check_partner.mjs <oja>/oja_market --origin <shop>` | read | OK |
| Q20 | `python3 sites/tundolari/tests/bridge_share_check.py <oja> rct_VJXtQOeDgBoOXDVB <shop> https://<Q17 id prefix>.tundolari-foodstuff.pages.dev` | read | `<shop>` gets `get_market_state` and `verify_receipt`, and the receipt verifies. The per-deploy address gets only the catalogue |
| Q21 | `cross_site_check.py` run locally with `SHOP_URL=<shop> OJA_URL=<oja> SHOP_DIST=dist/tundolari-production OJA_DIST=dist/oja-production BROWSERS="chromium firefox"` (a space, not a comma); `node <aw>/conformance/check_site.mjs <shop>/ --chrome /usr/bin/google-chrome` | read: a market read, no deal | "CROSS-SITE CHECK OK" in both; Result: PASS. Local, because CI may not name production (`ci-guards`) |

## F. The seller page and the export listings

| # | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| Q21b | `sha256sum $K/seed-keys.json`, before Q22 and again after Q23 (added by the owner with A4) | read | the same hash. If it differs: stop, and wait for the owner to rerun `~/backup-keys.sh` and confirm, before Q24 |
| **Q22** | `sh -c 'ADMIN_TOKEN="$(cat $K/admin-token)" SEED_KEYS_OUT=$K/seed-keys.json node arbiter/scripts/seed.mjs <arbiter> "" <oja> --seller-origin tundolari-foodstuff=<shop>'` | **changes state**: one seller row, two listings, three events | the first line must be `floors: random, kept only by the arbiter`. Then `seed: {"sellers":{"created":0,"updated":1,"unchanged":2},"listings":{"created":2,"updated":0,"unchanged":8}}`. Any `updated` listing: stop and report. Before any retry, run Q23's catalogue read: the seed writes only what is missing, and keeps a floor already set |
| Q23 | the Q22 command with `--expect-unchanged`; the catalogue | read | exit 0, nothing written. 10 items: the 8 NGN ones unchanged; sesame USD 45.00 and shea butter USDC 12.50, both Okapemi, "(export price)". Tundolari's `vendor_origin` is `<shop>`, the others `<oja>` |
| **Q24** | `VERIFY_RECEIPTS=<the two version 1 ids> OJA_URL=<oja> OJA_DIST=dist/oja-production python3 sites/oja/tests/browser_check.py` (scripted model, no screenshots) | **changes state**: four simulated deals in the public log (NGN ×2, USD, USDC) | both old receipts Valid; 0 violations. The floors haven't changed since 21 Dec, so NGN is as in A3: manual Zuvaleko ₦91,200 and Tundolari ₦94,400; agent Tundolari ₦160,000 and Okapemi ₦163,200. Zuvaleko's rice may add a third offer from 72 h. The export floors are random, so USD is between $40.32 and $42.88, and USDC between 11.20 and 12.00. Read the output before any repeat: deals already made stay |
| Q25 | `node scripts/check-receipts.mjs production` with Q3b's two and Q24's four, each `=2:<currency>:<the amount Q24 printed>` | read | exit 0. Version 2: the four `*_minor` amounts and no `*_cents`, the currency id and decimals equal to the signed table, key `b737437804620e87`. Version 1 as in Q3b |
| Q26 | full verify; `curl -sS <arbiter>/health` | read | `ok`, `done`, `n` + 19 (3 from the seed, 4 deals × 4); health as in Q13 |

Q24 is what proves version 2 receipts on production. Without it, the first one would be a visitor's.

## G. Afterwards

| # | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| Q27 | `gh workflow run conformance.yml --ref main`, then `gh run watch <id> --exit-status` | read (GitHub runner) | production Oja PASS with "2 agents: oja_steward, oja_dealer". The run has one job per site: read the job named after `<oja>` |
| Q28 | after the next 02:00 UTC: health, checkpoint, full verify, and the KV anchor (`npx wrangler kv key get checkpoint:latest`, as in A3 step 16) | read | a checkpoint of that night, signed by `b737437804620e87`; the anchor names the same `last_seq` |
| **Q29** | only after Q28: tag the commit `/health` reports: `git tag -a v0.2 -m "v0.2" <sha> && git push origin v0.2` | **changes state**: a public tag | `test:m2` then also protects this release, as `v0.1` does now. If the tag exists on another commit, stop |

## Stop and retry

- Stop at the first unexpected result, and keep the error text. A timeout doesn't mean nothing happened: run the step's check before repeating it.
- A read that fails on the network may be repeated; both outputs are kept. After a 429 `rate_limited_ip`, wait 60 s.
- **Q9 (the migration):** run Q10's list first.
  - Nothing pending: it was applied; go on.
  - 0005 pending: check whether the columns exist (`SELECT COUNT(*) AS n FROM pragma_table_info('mandates') WHERE name = 'currency'`). `n` = 0: Q9 may be run again, and it takes a new bookmark. `n` = 1: stop and report.
- **Q13 says `migrations_pending`:** never roll the Worker back for that. Check Q10, then stop and report.
- **Q24 stops on `identical_terms`:** that request wrote nothing (its random deadline repeated an earlier one), and Q24 may be run once more. Q26's count grows by 4 for each deal the first run made.
- **Q24 prints all four receipts, then times out in its last part, "Connect with Otari"** (as on staging, T10): don't repeat Q24; the deals stand. That part makes no deal and its host is mocked. Run it alone, from a scratch copy of `browser_check.py` without steps 2 to 8, and go on only if it passes.
- **The scripted model** (`node sites/oja/tests/fake-llm.mjs 8799`) must be running before Q7b, Q14b, Q21 and Q24.
- Short reports after B, C, D, E and F.

## Undo (each needs your approval at the time; the arbiter before Oja)

| | When | Command | Note |
| --- | --- | --- | --- |
| U1 | Oja fails in B (the arbiter is still `v0.1`) | `(cd sites/oja && npx wrangler rollback <oja-previous> --env production -m "undo end of sprint" -y)` | back to the one-agent network, with no bridge caller |
| U2 | the arbiter fails in D (no export listing yet) | `(cd arbiter && npx wrangler rollback eb4b561f-48f9-4936-8cfd-f5c5967790ac --env production -m "undo 4.0.0" -y)` | `v0.1` runs on 0005; the database stays as it is. Oja stays: it reads both versions |
| U3 | the arbiter fails after Q22 | runbook R3a: set both export listings' stock to 0, wait 15 minutes, then U2 | an older arbiter would otherwise try to offer them |
| U4 | the storefront or the seller page | the Q22 command without `--seller-origin` (Tundolari's page is `<oja>` again), then, if wanted, `npx wrangler pages deployment delete <Q17 id> --project-name tundolari-foodstuff` | in that order, so Oja never links to a missing page |
| U5 | Oja, after a version 2 receipt exists | U2 or U3 first, then U1 | the old Oja shows no amount for version 2 receipts, although their signatures verify |

- **The migration isn't undone:** 0005 only adds. A restore to Q9's bookmark (R7) needs separate approval and loses everything written since.
- Deleting a deployment or a listing needs separate approval.
- The simulated deals and all events stay in the public log.

## Optional, owner-run

`real_model_check.py <oja>` with your own key, for the dealer's per-turn time and cost on production. Keep no screenshots.
