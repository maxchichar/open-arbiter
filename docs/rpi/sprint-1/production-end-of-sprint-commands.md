# Production, end of Sprint 1 (draft for the owner's A-approval; NOT approved, NOT run)

This list replaces `production-oja-redeploy-commands.md` (R0 to R10). It covers that redeploy and adds slice 6: the storefront and its seller page.

**What ships, in this order:**
1. **The Oja redeploy (Worker `oja-production`):**
   - the two-agent network, with `oja_dealer` the only agent that negotiates and accepts (#20);
   - the bridge hardening (#21);
   - the runtime re-pin to `4eff5fc` (#25);
   - production `bridge_callers` set to exactly `https://tundolari-foodstuff.pages.dev`.
2. **The first storefront deploy** to the Pages project `tundolari-foodstuff`, on its production branch `main`.
3. **The production `seller_page` for Tundolari Foodstuff**, set to `https://tundolari-foodstuff.pages.dev`: one seed run, one `VENDOR_UPDATED` event.

**What doesn't ship:**
- no arbiter deploy;
- no migration, secret, KV or key change;
- no new Cloudflare resource (the Pages project exists, P0 to P3);
- no listing or floor change;
- not P5.7 (it would get its own list).

**Oja before the arbiter (owner, 24 Dec):**
- In any production list that ships both, Oja goes first, the earlier production receipts are checked on the new Oja, and the arbiter follows; undo goes arbiter first, then Oja.
- This list ships no arbiter. But main now carries multi-currency Oja (slice 3b, #38), which verifies version 2 receipts. Production's arbiter (`v0.1`) issues only version 1, so Q7b checks those on the new Oja.
- The production arbiter's multi-currency deploy (migration 0005, then slice 3a) gets its own list after this one, in that order.

Oja goes before the storefront, so that Oja's bridge shares `verify_receipt` with the storefront from its first page view. The seller page goes last, so that Oja never links to an address that is not served yet.

## Before the run: one prep PR (needs merge approval)

- `sites/oja/environments.json`: production `"bridge_callers": ["https://tundolari-foodstuff.pages.dev"]`.
- `sites/tundolari/environments.json`: production `"oja_page": "https://oja-production.openarbiter.workers.dev/"`.
- Tests stay green. `npm run build:oja -- production` and `npm run build:tundolari -- production` must build and pass their checks. The staging builds stay byte-identical (diff against the deployed staging `js/config.js`).
- Merged with a merge commit, CI green. Nothing is deployed by the merge.

## Steps

Run from the repo root on clean `main` at the stated commit, with `CLOUDFLARE_ACCOUNT_ID` exported (never written).

Shorthands:
- `<oja>`: `https://oja-production.openarbiter.workers.dev`
- `<shop>`: `https://tundolari-foodstuff.pages.dev`
- `<arbiter>`: `https://open-arbiter-production.openarbiter.workers.dev`
- `K`: `~/.config/open-arbiter/production`
- `E`: `docs/rpi/sprint-1/evidence/s1.6-production`

Each step is saved unfiltered by `node scripts/save-output.mjs $E/<step>.txt -- …`. The admin token goes from its file into the environment or a header, never an argument, URL or evidence. Seeding prints no floor.

| # | Command | Effect | Expected / if it fails |
| --- | --- | --- | --- |
| Q0 | `git rev-parse HEAD` = `origin/main`; `git status --porcelain` empty; `gh run list --commit <sha>` | read | ci success on the stated commit; the staging checks for this commit passed. Else stop |
| Q1 | `(cd sites/oja && npx wrangler deployments list --env production)` | read | record `<oja-previous>`, the rollback target |
| Q2 | `npx wrangler pages deployment list --project-name tundolari-foodstuff` | read | no deployment. If any: stop |
| Q3 | `curl -sS <arbiter>/health`; `curl -sS -H "Origin: https://example.com" <arbiter>/v1/catalog`; `curl -sS <arbiter>/v1/audit/checkpoint` | read | record `version.git`. Every `vendor_origin` is `<oja>`, with 8 items. Record `last_seq` |
| Q4 | `npm run deploy:oja -- production --dry-run` | read: build and agreement checks, no upload | config, manifest and `_headers` agree, and `BRIDGE_CALLERS` is exactly `<shop>`. Else stop |
| **Q5** | `npm run deploy:oja -- production --confirm-production` | **changes state**: public Oja | record the version. A code deploy may be repeated as is, after Q1 shows no new version |
| Q6 | `curl -sS <oja>/js/config.js \| cmp - dist/oja-production/js/config.js`; the same for `oja_market.network.json` and `runtime/README.md` | read | all equal. Wait 30 s and repeat once, then stop |
| Q7 | `node scripts/check-headers.mjs <oja> dist/oja-production/_headers` | read | every rule served. Else stop; undo U1 |
| Q7b | `VERIFY_ONLY=1 VERIFY_RECEIPTS=rct_VJXtQOeDgBoOXDVB,rct_xmZns5fu-GWyczeM OJA_URL=<oja> OJA_DIST=dist/oja-production python3 sites/oja/tests/browser_check.py` (no screenshots) | read (no deal) | each "Valid: signed by the arbiter … (currency NGN, iso4217:NGN, 2 decimals)"; 0 violations; "VERIFY ONLY OK". Else stop; undo U1 |
| Q8 (optional) | `browser_check.py` with `OJA_URL=<oja> OJA_DIST=dist/oja-production` (scripted model, no screenshots) | **changes state**: two simulated deals in the public log | OK, 0 violations. On failure, read the receipt count (`(cd arbiter && npx wrangler d1 execute open-arbiter-production --env production --remote --command "SELECT COUNT(*) FROM receipts")`), report it and stop |
| **Q9** | `npm run deploy:tundolari -- production --confirm-production` | **changes state**: the first `tundolari-foodstuff` deployment, branch `main` | exit 0. **Repeat only if Q10 shows no deployment** |
| Q10 | Q2 again | read | one deployment: Production, `main`, source = the stated commit. Record its id; its per-deploy address is never used |
| Q11 | `curl -sS <shop>/js/config.js \| cmp - dist/tundolari-production/js/config.js`; `node scripts/check-headers.mjs <shop> dist/tundolari-production/_headers --site tundolari` | read | equal; every rule served; unpublished paths 404 |
| Q12 | `node <aw-4eff5fc>/skills/agentify-website/scripts/check_partner.mjs <oja>/oja_market --origin <shop>` | read | OK |
| Q13 | `python3 -I sites/tundolari/tests/bridge_share_check.py <oja> rct_VJXtQOeDgBoOXDVB <shop> https://<Q10 id prefix>.tundolari-foodstuff.pages.dev` (a production receipt from A3) | read | `<shop>` gets `get_market_state` and `verify_receipt`, and the receipt verifies against the pinned production key. The per-deploy address gets the catalogue only, with `verify_receipt` refused |
| Q14 | `cross_site_check.py` run locally with `SHOP_URL=<shop> OJA_URL=<oja> SHOP_DIST=dist/tundolari-production OJA_DIST=dist/oja-production`, `BROWSERS=chromium,firefox` (plus `webkit` if its libraries are installed), and `node <aw-4eff5fc>/…/check_site.mjs <shop>/` | read: a market read only, no deal | CROSS-SITE CHECK OK in each browser; check_site PASS. These run locally, because CI workflows may not name production (`ci-guards`) |
| **Q15** | `sh -c 'ADMIN_TOKEN="$(cat $K/admin-token)" SEED_KEYS_OUT=$K/seed-keys.json node arbiter/scripts/seed.mjs <arbiter> "" <oja> --seller-origin tundolari-foodstuff=<shop>'` | **changes state**: one vendor row, one `VENDOR_UPDATED` | the first line must be `floors: random, kept only by the arbiter`, then `seed: {"sellers":{"created":0,"updated":1,"unchanged":2},"listings":{"created":0,"updated":0,"unchanged":8}}`. Any listing write: stop and report (the catalogue and mechanism are unchanged since the 21 Dec seed, so the kept floors stay). Before any retry, run Q16 first |
| Q16 | Q3's catalogue read again; then the same seed with `--expect-unchanged` | read (Q15 again writes only if Q15 did not finish) | Tundolari's `vendor_origin` = `<shop>`, the others `<oja>`. The second run writes nothing, exit 0 |
| Q17 | `bash -c 'curl -sS -H @<(printf "authorization: Bearer %s\n" "$(cat $K/admin-token)") "<arbiter>/v1/audit/verify?full=1"'` (page with `after` until `done`); `curl -sS <arbiter>/health` | read | `ok: true`, `done: true`; `version.git` = Q3 (the arbiter is untouched) |
| Q18 | `gh workflow run conformance.yml --ref main`, then `gh run watch <id> --exit-status` | read (GitHub runner) | production Oja PASS with "2 agents: oja_steward, oja_dealer" |

## Undo (each needs its own approval at the time)

- **U1:** `(cd sites/oja && npx wrangler rollback <oja-previous> --env production -m "undo S1 production" -y)`. It is a code rollback: the one-agent network and an empty `bridge_callers` come back.
- **U2:** `npx wrangler pages deployment delete <Q10 id> --project-name tundolari-foodstuff`. Deleting a Pages deployment needs separate approval.
- **U3:** the Q15 seed without `--seller-origin`. Every page goes back to `<oja>`; it adds one more `VENDOR_UPDATED`, and the chain keeps both.
- The Q8 deals stay in the public log, as after A3.

## Optional, owner-run

`real_model_check.py <oja>` with your own key, for the dealer's per-turn time and cost on production. Keep no screenshots.
