# Production: code-only Oja redeploy (draft for the owner's review at the end of Sprint 1; NOT approved, NOT run)

**Superseded** by `production-end-of-sprint-commands.md` (24 Dec), which keeps these steps and adds the arbiter with its migration, the storefront, production `bridge_callers`, the seller page and the export listings.

**What ships:**
- The two-agent network (#20, `oja_dealer` alone negotiates and accepts).
- The bridge hardening (#21: Trusted Types on `/bridge/*`; `verify_receipt` shared with the listed callers, and production's list stays `[]`).
- The runtime re-pin to `4eff5fc` (#25: unknown consent answers decline; Otari signs in per region; `https://otari.ai` leaves `connect-src`).

**What doesn't:**
- No migrations, secrets or KV changes.
- No arbiter deploy and no seed.
- No Pages deploy.
- No change to the pinned keys or to `seller_page`.

Only the Worker `oja-production` changes.

Before step 1, state the commit. It must be on `main`, have CI green, and have passed the staging checks (S1.7 staging evidence). Run from the repo root on a clean `main` at that commit, with `CLOUDFLARE_ACCOUNT_ID` exported (private, not written here). `<oja>` is `https://oja-production.openarbiter.workers.dev` and `<arbiter>` is production's `arbiter_url` in `sites/oja/environments.json`.

| # | Command | Effect | If it fails |
| --- | --- | --- | --- |
| R0 | `git rev-parse HEAD` equals `git rev-parse origin/main`; `git status --porcelain` is empty; `gh run list --commit <sha>` shows ci (and conformance, if run) succeeded | read | stop and report |
| R1 | `(cd sites/oja && npx wrangler deployments list --env production)`: record the current version id as `<previous>` | read: the rollback target | stop and report |
| R2 | `curl -s <arbiter>/health`: record `version.git` | read: the arbiter before | stop and report |
| R3 | `npm run deploy:oja -- production --dry-run` | read: builds `dist/oja-production/` and checks that the config, manifest and `_headers` agree. Nothing is uploaded | stop and report |
| R4 | `npm run deploy:oja -- production --confirm-production` | **changes state**: public Oja. Record the new version id | a code deploy may be repeated as is; first run R1 to see whether a new version exists |
| R5 | `curl -s <oja>/oja_market.network.json \| cmp - sites/oja/oja_market.network.json` and `curl -s <oja>/runtime/README.md \| cmp - sites/oja/runtime/README.md` | read: the two-agent network and the `4eff5fc` runtime are served | wait 30 s and repeat once, then stop |
| R6 | `node scripts/check-headers.mjs <oja> dist/oja-production/_headers` | read: every `_headers` rule is served, including `/bridge/*` with Trusted Types and a `connect-src` without `https://otari.ai` | stop. Undo with R10 |
| R7 | `browser_check.py` with `OJA_URL=<oja> OJA_DIST=dist/oja-production` (scripted model on 8799, no screenshots) | **changes state**: two simulated deals that stay in the public log. Receipts must verify with the pinned key, the demo banner must show, and the scripted calls must show only `oja_dealer` negotiating and accepting. 0 CSP violations | a failed run may already have made a deal. Read the receipt count before and after with `(cd arbiter && npx wrangler d1 execute open-arbiter-production --env production --remote --command "SELECT COUNT(*) FROM receipts")`, report it, then stop |
| R8 | `gh workflow run conformance.yml --ref main`, then `gh run watch <id> --exit-status` | read (GitHub runner, no credential): production must PASS with "2 agents: oja_steward, oja_dealer" and P1 to P6 (P2 INFO) | stop and report. Undo only on the owner's word |
| R9 | `curl -s <arbiter>/health` | read: `version.git` equals R2 (the arbiter is untouched) | stop and report |

**Undo (R10):** `(cd sites/oja && npx wrangler rollback <previous> --env production -m "undo S1 Oja redeploy" -y)`. It serves the version from R1 again. Nothing else changed, so there is nothing else to undo. The R7 deals stay in the public log, as they did after A3 step 15.

**Optional, owner-run:** `real_model_check.py <oja>` with the owner's own key. It gives the dealer's per-turn cost on production. Keep no screenshots.

**Not in this list:**
- The Tundolari storefront on Pages (`tundolari-foodstuff`).
- Production `bridge_callers` (the production Pages address only).
- Any `seller_page` change.

These come later, through the production list the owner approves (plan slice 6).
