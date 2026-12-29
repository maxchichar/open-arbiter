# Staging: the assistant's shorter turn, and the fast Google default on both sites (approved and run on 28 Dec 2026)

**Run on 28 Dec 2026, passed: [results](staging-results.md).** **Approved by the owner on 28 Dec 2026**, with the storefront added so that both sites go in one run (J10 to J14; J15 to J17 were J9 to J11). Production waits for the owner's real-model run on staging.

**What ships:** this pull request, in two deploys per site (runbook R8): first **Oja**, then the **storefront**, where only `site.js` changes: a Google key gets `gemini-3.5-flash-lite` there too. The arbiter stays as it is: no file of its changes.

**What doesn't ship:** no change in `arbiter/src/`, the runtime, the page policy, `connect-src`, the bridge or its callers; no migration, seed, listing, secret or key; nothing on production.

**From:** `D`, the head of `main` once this pull request is merged, with CI green. `main` stays at `D` from J0 to J17. **Staging now:** all three at `8fae1a1`; Oja is version `c3274f52-be50-410a-bd53-7a77840ac153`, the storefront deployment `702f2d0c`.

**Names:** `A=https://open-arbiter-staging.openarbiter.workers.dev`, `O=https://oja-staging.openarbiter.workers.dev`, `S=https://tundolari-foodstuff-staging.pages.dev`, `E=~/oa-evidence/staging-assistant-turn`, `R11` = the eleven receipts of the last run (H20). Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. The full verify reads the admin token from its file into a header. The five steps in **bold** change state: four deploys, and J16's deals.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| J0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <D> --workflow ci`; `npm ci`; `npx wrangler --version`; `npm audit`; `npm run design -- --check` | read; installs packages here | HEAD = origin/main = `D`, clean, CI success, wrangler 4.172.1, 0 advisories, built files match. Else stop |
| J1 | `curl -sS $A/health`; save `$O/`, `$O/vendor` and `$S/`; full verify | read | git `8fae1a1`, 4.0.0, 0005/0005; `ok`, `done`. Record the event count `n` (222 after H20) |
| J2 | `npx wrangler deployments list --env staging` in `sites/oja/`; `npx wrangler pages deployment list --project-name tundolari-foodstuff-staging` | read | the version and the deployment above, from `8fae1a1`: the undo targets. Anything else: stop |
| J3 | `npm run deploy:<oja\|tundolari> -- staging --files --dry-run` | read: builds, uploads nothing | "the live … unchanged", and the new folders `/v/2cd25793ca2eb68d/` and `/v/156f2cf89fc40e72/`, as in the builds of 28 Dec |
| **J4** | `npm run deploy:oja -- staging --files` | **changes state**: staging Oja, the old pages with the new files | record the version |
| J5 | `node scripts/check-served.mjs oja staging`; J1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-staging/_headers` | read | every file as built; both pages byte for byte as before; every rule served. Else undo. Go on at least 60 s after J4 |
| **J6** | together: `node scripts/check-served.mjs oja staging --watch`, and 5 s later `npm run deploy:oja -- staging` | **changes state**: staging Oja, the new pages | record the version. The watch: no file missing or of another version |
| J7 | as J5, without comparing the pages | read | as J5 |
| J8 | `node sites/oja/tests/fake-llm.mjs 8799` runs here from now to J16; `VERIFY_ONLY=1 VERIFY_RECEIPTS=<R11, comma-separated> OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | read (no deal) | all eleven older receipts valid; 0 policy violations. Else undo |
| J9 | read the storefront's page once more: `$S/` with `cmp` against J1's | read | byte for byte as before: Oja's deploys don't touch it |
| **J10** | `npm run deploy:tundolari -- staging --files` | **changes state**: staging storefront, the old page with the new files | record the deployment. Repeat only if `pages deployment list` shows no new one |
| J11 | `node scripts/check-served.mjs tundolari staging`; J1's page with `cmp`; `node scripts/check-headers.mjs $S dist/tundolari-staging/_headers --site tundolari` | read | as J5. Go on at least 60 s after J10 |
| **J12** | together: `node scripts/check-served.mjs tundolari staging --watch`, and 5 s later `npm run deploy:tundolari -- staging` | **changes state**: staging storefront, the new page | as J6 |
| J13 | as J11, without comparing the page | read | as J11 |
| J14 | the storefront in a browser with a made-up Google key, nothing sent (`GET` only) | read | the Model field gets `models/gemini-3.5-flash-lite`; no request to Google |
| J15 | together: `gh workflow run cross-site.yml --ref main`; `gh workflow run load-check.yml --ref main -f where=staging` | read: GitHub runners visit the public sites | the storefront still gets its answer from Oja's changed network in three browsers; the spec §6 cases (X5b is the known gap); upstream's checker PASS; Oja about 88 of 95 KB, the storefront about 60 of 75, all four pages within their times |
| **J16** | `OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` (scripted model, no screenshots) | **changes state**: four simulated deals in staging's public log | every receipt valid; the chat's bid and purchase in five model calls each; 0 policy violations |
| J17 | full verify; `node scripts/check-receipts.mjs staging …` for `R11` and J16's four | read | `ok`, `done`; `n` + 16 events unless a visitor dealt meanwhile; all valid |

**J16 makes deals** because the change is in how the assistant buys: it now picks the offer by seller, item, quantity and total. That is shown on staging so that production needs no deal.

**Stop** at the first unexpected result. A read that fails on the network may be repeated; every output is kept. A deploy that fails on the network is repeated only after the list of deployments shows that no new version came. A watch that ends without having seen the old page is reported and isn't a failure: J7 or J13 decides. If J16 stops after making deals, it isn't repeated. Over a limit in J15: stop and report, no undo. Not between 01:55 and 02:10 UTC.

## Undo (only after a failed check, with your approval)

| After | Back to | Command |
| --- | --- | --- |
| J4 | `c3274f52-be50-410a-bd53-7a77840ac153` | `(cd sites/oja && npx wrangler rollback <version> --env staging -m "undo J4" -y)` |
| J6 | J4's version: the old pages with both pages' files. Never past it in one go | the same |
| J10, J12 | deployment `702f2d0c`, or J10's | in the Cloudflare dashboard, roll the project back (wrangler has no command for it) |

## After it passes: your part

1. **The real-model run.** On Oja (and on the storefront, if you try it too), in the settings, delete the setup saved on 27 December: a saved setup keeps its old model. Enter the Google key again; the Model field must show `models/gemini-3.5-flash-lite`. Then send the same two messages as last time. Good: both finish, with one confirmation each. If a message fails, tell me its text and what the box under the chat says.
2. **Look at the chat without its forms and cards**, on a phone too.
3. **The Orca pass**, which now includes the box under the chat: it is read out once after a failed message. (Without a failure there is nothing to hear.)

The key and the chat go from your browser to Google. On the free tier Google may use the content to improve its products, so type no private data.
