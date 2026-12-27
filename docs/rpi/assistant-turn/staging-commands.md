# Staging: the assistant's shorter turn (for approval, not run)

**What ships:** this pull request, on **Oja only**, in two deploys (runbook R8). The arbiter and the storefront stay as they are: no file of theirs changes.

**What doesn't ship:** no change in `arbiter/src/`, the runtime, the page policy, `connect-src`, the bridge or its callers; no migration, seed, listing, secret or key; nothing on production.

**From:** `D`, the head of `main` once this pull request is merged, with CI green. `main` stays at `D` from J0 to J11. **Staging now:** all three at `8fae1a1`; Oja is version `c3274f52-be50-410a-bd53-7a77840ac153`.

**Names:** `A=https://open-arbiter-staging.openarbiter.workers.dev`, `O=https://oja-staging.openarbiter.workers.dev`, `E=~/oa-evidence/staging-assistant-turn`, `R11` = the eleven receipts of the last run (H20). Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. The full verify reads the admin token from its file into a header. The three steps in **bold** change state: two deploys, and J10's deals.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| J0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <D> --workflow ci`; `npm ci`; `npx wrangler --version`; `npm audit`; `npm run design -- --check` | read; installs packages here | HEAD = origin/main = `D`, clean, CI success, wrangler 4.172.1, 0 advisories, built files match. Else stop |
| J1 | `curl -sS $A/health`; save `$O/` and `$O/vendor`; full verify | read | git `8fae1a1`, 4.0.0, 0005/0005; `ok`, `done`. Record the event count `n` (222 after H20) |
| J2 | `npx wrangler deployments list --env staging` in `sites/oja/` | read | the version above: the undo target. Anything else: stop |
| J3 | `npm run deploy:oja -- staging --files --dry-run` | read: builds, uploads nothing | "the live … unchanged", and the new folder `/v/2cd25793ca2eb68d/`, as in the build of 28 Dec |
| **J4** | `npm run deploy:oja -- staging --files` | **changes state**: staging Oja, the old pages with the new files | record the version |
| J5 | `node scripts/check-served.mjs oja staging`; J1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-staging/_headers` | read | every file as built; both pages byte for byte as before; every rule served. Else undo. Go on at least 60 s after J4 |
| **J6** | together: `node scripts/check-served.mjs oja staging --watch`, and 5 s later `npm run deploy:oja -- staging` | **changes state**: staging Oja, the new pages | record the version. The watch: no file missing or of another version |
| J7 | as J5, without comparing the pages | read | as J5 |
| J8 | `node sites/oja/tests/fake-llm.mjs 8799` runs here from now to J10; `VERIFY_ONLY=1 VERIFY_RECEIPTS=<R11, comma-separated> OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | read (no deal) | all eleven older receipts valid; 0 policy violations. Else undo |
| J9 | together: `gh workflow run cross-site.yml --ref main`; `gh workflow run load-check.yml --ref main -f where=staging` | read: GitHub runners visit the public sites | the storefront still gets its answer from Oja's changed network in three browsers; the spec §6 cases (X5b is the known gap); upstream's checker PASS; Oja about 88 of 95 KB, all four pages within their times |
| **J10** | `OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` (scripted model, no screenshots) | **changes state**: four simulated deals in staging's public log | every receipt valid; the chat's bid and purchase in five model calls each; 0 policy violations |
| J11 | full verify; `node scripts/check-receipts.mjs staging …` for `R11` and J10's four | read | `ok`, `done`; `n` + 16 events unless a visitor dealt meanwhile; all valid |

**J10 makes deals** because the change is in how the assistant buys: it now picks the offer by seller, item, quantity and total. That is shown on staging so that production needs no deal.

**Stop** at the first unexpected result. A read that fails on the network may be repeated; every output is kept. A deploy that fails on the network is repeated only after the list of deployments shows that no new version came. A watch that ends without having seen the old page is reported and isn't a failure: J7 decides. If J10 stops after making deals, it isn't repeated. Over a limit in J9: stop and report, no undo. Not between 01:55 and 02:10 UTC.

## Undo (only after a failed check, with your approval)

| After | Back to | Command |
| --- | --- | --- |
| J4 | `c3274f52-be50-410a-bd53-7a77840ac153` | `(cd sites/oja && npx wrangler rollback <version> --env staging -m "undo J4" -y)` |
| J6 | J4's version: the old pages with both pages' files. Never past it in one go | the same |

## After it passes: your part

1. **The real-model run.** In the settings, delete the setup saved on 27 December: a saved setup keeps its old model. Enter the Google key again; the Model field must show `models/gemini-3.5-flash-lite`. Then send the same two messages as last time. Good: both finish, with one confirmation each. If a message fails, tell me its text and what the box under the chat says.
2. **Look at the chat without its forms and cards**, on a phone too.
3. **The Orca pass**, which now includes the box under the chat: it is read out once after a failed message. (Without a failure there is nothing to hear.)

The key and the chat go from your browser to Google. On the free tier Google may use the content to improve its products, so type no private data.
