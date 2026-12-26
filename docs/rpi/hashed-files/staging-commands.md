# Staging: hashed files, smaller fonts, quieter announcements (run on 26 Dec 2026)

**Done, all as expected:** [`staging-results.md`](staging-results.md).

**What ships:** #71 (fonts cut to the characters in use), #73 (Oja's offers region says only what changed) and #75 (hashed file addresses). **Every site takes two deploys** (runbook R8): first the new files beside the page that is live, then the new page. Order: the arbiter, Oja, the storefront.

**What doesn't ship:** no migration, seed, listing, secret, key or KV change; no policy, `connect-src` or bridge change; no change in `arbiter/src/`; nothing on production.

**From:** `D`, the head of `main` once this pull request is merged, with CI green. `main` stays at `D` from H0 to H20. **Staging now:** all three at `45ae5f7`.

**Names:** `A=https://open-arbiter-staging.openarbiter.workers.dev`, `O=https://oja-staging.openarbiter.workers.dev`, `S=https://tundolari-foodstuff-staging.pages.dev`, `E=~/oa-evidence/staging-hashed`, `R="rct_I4lxJlRvDzi6qMkK rct_Gc0W1SxVKdIS5dN0 rct_jcPK4ewXyFW_uCBH"`, `R7` = `R` and V14's four (`rct_KUAR9UJvGwq3fRB_ rct_SenLV18kmR-ixROP rct_58gAwpL3FKD0PkaU rct_n-QUdnHpNBI3GBgd`). Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. The full verify reads the admin token from its file into a header. Steps in **bold** change state: six deploys, and H19's deals.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| H0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <D> --workflow ci`; `npm ci`; `npx wrangler --version`; `npm audit`; `npm run design -- --check` | read; installs packages here | HEAD = origin/main = `D`, clean, CI success, wrangler 4.172.1, 0 advisories, built files match. Else stop |
| H1 | `curl -sS $A/health`; save `$A/` (as a program and as a browser), `$A/.well-known/jwks.json`, `$A/v1/catalog`, `$O/`, `$O/vendor`, `$S/`; full verify | read | git `45ae5f7`, 4.0.0, 0005/0005, kid `07b28474641bdfb3`; `ok`, `done`. Record the event count `n` (206 after V16) |
| H2 | `npx wrangler deployments list --env staging` in `arbiter/` and in `sites/oja/`; `npx wrangler pages deployment list --project-name tundolari-foodstuff-staging` | read | record the three current versions: the undo targets |
| H3 | `npm run deploy:<arbiter\|oja\|tundolari> -- staging --files --dry-run` | read: builds, uploads nothing | "the live … unchanged", and the new folders `/ui/v/5436a201222f58ce/`, `/v/b3c648a5eba29e8f/`, `/v/13a1b2a10308f5d9/`, as in today's dry run |
| **H4** | `npm run deploy:arbiter -- staging --files` | **changes state**: staging arbiter, the old page with the new files | record the version (its tag ends in `-files`) |
| H5 | `node scripts/check-served.mjs arbiter staging`; `/health`; H1's four files of the arbiter with `cmp`; `node scripts/check-headers.mjs $A dist/arbiter-staging/_headers --site arbiter` | read | every file as built; git = `D`; page and data byte for byte as before; every rule served. Else undo. Go on at least 60 s after H4 |
| **H6** | together: `node scripts/check-served.mjs arbiter staging --watch`, and 5 s later `npm run deploy:arbiter -- staging` | **changes state**: staging arbiter, the new page | record the version. The watch visits the page all through the change: it must see the old page, then the new one ten times in a row, and **no file missing or of another version** |
| H7 | as H5, without comparing the page | read | as H5 |
| H8 | `BROWSERS=<chromium, firefox, webkit> PAGE_LIVE=staging ARBITER_URL=$A RECEIPTS="$R" python3 arbiter/test/page_check.py`, each at least 60 s after the one before | read (`GET` only) | 9 of 9 each |
| **H9** | `npm run deploy:oja -- staging --files` | **changes state**: staging Oja, the old pages with the new files | record the version |
| H10 | `node scripts/check-served.mjs oja staging`; H1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-staging/_headers` | read | as H5. Go on at least 60 s after H9 |
| **H11** | together: `node scripts/check-served.mjs oja staging --watch`, and 5 s later `npm run deploy:oja -- staging` | **changes state**: staging Oja, the new pages | as H6 |
| H12 | as H10, without comparing the pages | read | as H10 |
| H13 | `node sites/oja/tests/fake-llm.mjs 8799` runs here from now to H19; `VERIFY_ONLY=1 VERIFY_RECEIPTS=<R7, comma-separated> OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | read (no deal) | the seven older receipts valid on the new Oja, one by the retired key; 0 policy violations. Else undo |
| **H14** | `npm run deploy:tundolari -- staging --files` | **changes state**: staging storefront, the old page with the new files | record the deployment. Repeat only if `pages deployment list` shows no new one |
| H15 | `node scripts/check-served.mjs tundolari staging`; H1's page with `cmp`; `node scripts/check-headers.mjs $S dist/tundolari-staging/_headers --site tundolari` | read | as H5. Go on at least 60 s after H14 |
| **H16** | together: `node scripts/check-served.mjs tundolari staging --watch`, and 5 s later `npm run deploy:tundolari -- staging` | **changes state**: staging storefront, the new page | as H6 |
| H17 | as H15, without comparing the page | read | as H15 |
| H18 | together: `gh workflow run cross-site.yml --ref main`; `gh workflow run load-check.yml --ref main -f where=staging` | read: GitHub runners visit the public sites | the storefront asks Oja after consent in Chromium, Firefox and WebKit; the spec §6 cases (X5b is the known gap); upstream's checker PASS. **All three sites within their sizes and times** (below) |
| **H19** | `OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` (scripted model, no screenshots) | **changes state**: four simulated deals in staging's public log | every receipt valid; 0 policy violations |
| H20 | full verify; `node scripts/check-receipts.mjs staging …` for `R7` and H19's four | read | `ok`, `done`; `n` + 16 events unless a visitor dealt meanwhile; all valid |

**A deploy that fails on the network** is repeated only after `/health` (arbiter) or the list of deployments shows that no new version came. Look the hosts up first (`getent ahosts api.cloudflare.com`): a slow lookup here ended two tries of V10.

**Stop** at the first unexpected result. A read that fails on the network may be repeated; every output is kept. If a watch ends without having seen the old page (the change was quicker than the first visit), that is reported and isn't a failure: H7, H12 or H17 decide. If H19 stops after making deals, it isn't repeated. Over a limit in H18: stop and report, no undo. Not between 01:55 and 02:10 UTC.

## The load check, from a GitHub runner

The emulated network is the same as before (1.6 Mbit/s down, 768 kbit/s up, 300 ms per round trip); the runner's own connection adds 6 to 9 ms. Three first visits per page; the middle one counts.

**Staging today (`45ae5f7`):**

| Page | Own files, compressed | Main content (limit 2.5 s) | Usable (limit 5 s) | Assistant ready (limit 5 s) |
| --- | --- | --- | --- | --- |
| arbiter `/` | 73.1 of 80 KB | 0.86 s | 1.68 s | |
| Oja `/` | **95.7 of 95 KB** | 1.58 s | 2.17 s | 3.49 s |
| Oja `/vendor.html` | 63.5 of 70 KB | 1.12 s | 1.95 s | |
| storefront `/` | 67.0 of 75 KB | 1.51 s | 3.24 s | the same: its assistant comes last |

([run 51973934119](https://github.com/maxchichar/open-arbiter/actions/runs/51973934119))

**Oja is over its size budget today by 0.7 KB.** V15 reported it as within: the check counted too little (it is fixed here), and the sum by hand left out the manifest and network files. #71 takes about 10 KB off, so after H11 it should be about 87 KB.

**The times last night were this computer's connection.** From the runner, everything is within the limits.

## Undo (only after a failed check, with your approval)

| After | Back to | Command |
| --- | --- | --- |
| a first step (H4, H9) | H2's version | `npx wrangler rollback <version> --env staging -m "undo <step>" -y` in `arbiter/` or `sites/oja/` |
| a second step (H6, H11) | the first step's version, never past it in one go: it has the old page and both pages' files | the same |
| H14 or H16 | H2's deployment, or H14's | in the Cloudflare dashboard, roll the project back (wrangler has no command for it) |

No data changes except H19's deals, which stay in the log.

## After it passes

- **Your part:** the Orca pass and the real-model run, with the guide in [`../design-overhaul/staging-commands.md`](../design-overhaul/staging-commands.md). Better after H20 than now: from then on, Oja no longer reads all offers again every 30 seconds.
- **Then production:** one list for your review, [`../design-overhaul/production-commands.md`](../design-overhaul/production-commands.md).
