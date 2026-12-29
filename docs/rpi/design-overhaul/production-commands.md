# Production: the redesign and the assistant's shorter turn, together (run on 29 Dec 2026)

**Done, G0 to G21 passed:** [results](production-results.md), with one deviation at G5, G10 and G15. The list below is as it was approved.

**Approval A5, 29 Dec 2026:** the owner approved G0 to G21 as at `3baefa3`, plus the storefront's undo without the dashboard and its two added steps (below), from `C`. It starts only when the owner says "start production run". Any undo needs the owner's approval at the time.

One list for everything since the last production deploys. It replaces the arbiter-only draft in [`../sprint-3/production-commands.md`](../sprint-3/production-commands.md).

**From:** `C` = `fc8ad6b30948e51c73c0cab68b635b7b3c2b8da6`, the head of `main` (the merge of #78).

1. **Done, 28 Dec:** #78 is merged and its staging list J0 to J17 has passed ([results](../assistant-turn/staging-results.md)): staging's Oja and storefront run `C`.
2. **Done, 29 Dec:** your own real-model run on staging finished a bid and a purchase with `models/gemini-3.5-flash-lite`, receipt verified ([record](../assistant-turn/staging-results.md)).
3. **Done, 29 Dec:** in place of your pass with Orca, an [automated check on staging](screen-reader-check/README.md): everything passed but one point, which you accepted for now ("the receipt keyboard point is pre-existing and still announced").

The redesign itself has passed on staging already ([results](../hashed-files/staging-results.md), `8fae1a1`). `main` stays at `C` until G21 is done: this pull request is merged afterwards, with the results. It also carries the pre-push fix and the test isolation, which no deploy uses. The steps run in the checkout `.claude/worktrees/staging-j`, which is at `C`.

**What ships, in this order, each in two deploys (runbook R8):**

| | Now | Changes |
| --- | --- | --- |
| 1. **Arbiter** (Worker `open-arbiter-production`) | `eb4fec7`, no public page | the public page at the root, for browsers only; a retirement date in the published key set for a signing key that has one (production's has none, so that answer stays the same) |
| 2. **Oja** (Worker `oja-production`) | `f4049b1` | the new design and own fonts, the "Prices by OpenArbiter" badge, the counting price, the Safari keyboard fix (#68), preload hints (#69), announcements of changes only (#73); **the assistant's shorter turn (#78)**: five model calls instead of six, no forms or cards in the chat, a fast default model for Google keys, and a box that says what went through after a failed message |
| 3. **Storefront** (Pages project `tundolari-foodstuff`) | `f4049b1` | the same design work, without the counting price; the fast default model for Google keys (#78) |

All three also get the smaller fonts (#71) and hashed file addresses (#75), and are deployed with wrangler 4.172.1 (#70). #72, #74 and #76 change tests, tools and documents only.

**The arbiter's page goes first** because the badge on both sites leads to it.

**Page policies:** each site adds `font-src 'self'` for its own fonts, and Oja one style hash for the counting price. Both were approved with the design. Nothing else is added.

**What doesn't ship:** no migration, seed, listing, secret, key or KV change; no change to `connect-src`, the bridge's callers or what it shares; no new Cloudflare resource; not #49 or the two held branches.

**No deal on production.** Pricing, signing and the receipt format are the same as today, and so is the code that makes and checks deals: `arbiter-client.js` is unchanged, and in `market.js` and `site-actions.js` #78 changes only sentences that the assistant reads. In `money.js` the design work moved how amounts are written, for the counting price; how a receipt's amounts are read is the same. What is new is how the assistant finds the offer to accept (by seller, item, quantity and total); that was tried on staging (J16), with the same files but for the environment's addresses and keys. So there is no new receipt path to prove here. The older receipts show that checking works.

**Rehearsed locally, 26 Dec, and again on 28 Dec with #78, without contacting production** (`~/oa-evidence/production-sites/`): from the exact versions the sites run now, no page gets a missing or mixed file in either step. In the state between the two steps, the old pages start normally in Chromium, Firefox and WebKit, assistant included. One thing came after the last rehearsal: the storefront's default model for Google keys, a change in `site.js` alone. It has gone through both steps on staging (J10 to J14), not from production's older page.

**Names:** `A=https://open-arbiter-production.openarbiter.workers.dev`, `O=https://oja-production.openarbiter.workers.dev`, `S=https://tundolari-foodstuff.pages.dev`, `K=~/.config/open-arbiter/production`, `E=~/oa-evidence/production-sites`, `R="rct_VJXtQOeDgBoOXDVB rct_teq9yHBcimqPq7mr rct_LkBAHAAlSPlyU8uZ"`, `R6` = `R` and `rct_xmZns5fu-GWyczeM rct_VbApD2IV1acdoED_ rct_KF7Qt8z4X2JKeTrT`. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. The full verify reads the admin token from its file into a header. The six steps in **bold** change state.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| G0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <C> --workflow ci`; `node scripts/check-served.mjs <oja\|tundolari> staging`; `npm ci`; `npx wrangler --version`; `npm audit`; `npm run design -- --check` | read; installs packages here | HEAD = origin/main = `C`, clean, CI success; **staging's Oja and storefront serve exactly the files of `C`** (compared with `dist/` of the staging run; the arbiter there is still at `8fae1a1`: #78 changes no file of it); wrangler 4.172.1; 0 advisories. **Your Orca pass is done, or you waive it** (your real-model run passed, 29 Dec). Else stop |
| G1 | `curl -sS $A/health`; save `$A/` (as a program and as a browser), `$A/.well-known/jwks.json`, `$A/v1/catalog`, `$O/`, `$O/vendor`, `$S/`; full verify; checkpoint | read | Worker `af3841d8-5bea-4c60-a3e9-3661e69ae789`, git `eb4fec7…`, 4.0.0, 0005/0005, kid `b737437804620e87`; JSON at the root for both; 10 items; `ok`, `done`. Record the event count `n` (38 on 25 Dec) |
| G2 | `npx wrangler deployments list --env production` in `arbiter/` and in `sites/oja/`; `npx wrangler pages deployment list --project-name tundolari-foodstuff` | read | arbiter as in G1; Oja `4e7f81ca-cd9b-4cdf-a7bf-f27977f2e0f3`; one storefront deployment, from `f4049b1`. These are the undo targets. Anything else: stop |
| G3 | `npm run deploy:<arbiter\|oja\|tundolari> -- production --files --dry-run` | read: builds, uploads nothing | arbiter: "no page, as now", `/ui/v/5436a201222f58ce/`, the bindings as before plus `ASSETS`; Oja: 45 live files, `/v/c6129ef24c76e613/`; storefront: 40 live files, `/v/aa8354ef1d8113d6/` (both sites' names from offline builds of `C`, 28 Dec). No staging address or key in any build |
| **G4** | `npm run deploy:arbiter -- production --confirm-production --files` | **changes state**: production arbiter, still without a page | record the version |
| G5 | `node scripts/check-served.mjs arbiter production`; `/health`; G1's four files of the arbiter with `cmp`; `node scripts/check-headers.mjs $A dist/arbiter-production/_headers --site arbiter` | read | every file as built; git = `C`, the same kid and migration; all four byte for byte the same, JSON for a browser too; every rule served. Else undo. **Start at least 60 s after G4** |
| **G6** | together: `node scripts/check-served.mjs arbiter production --watch`, and 5 s later `npm run deploy:arbiter -- production --confirm-production` | **changes state**: production arbiter, the page appears | record the version. The watch: no file missing or of another version |
| G7 | as G5 | read | as G5, but a browser now gets the page at the root; a program still gets the same JSON |
| G8 | `BROWSERS=<chromium, firefox, webkit> PAGE_LIVE=production ARBITER_URL=$A RECEIPTS="$R" python3 arbiter/test/page_check.py`, each at least 60 s after the one before | read (`GET` only) | 9 of 9 each |
| **G9** | `npm run deploy:oja -- production --confirm-production --files` | **changes state**: production Oja, the old pages with the new files | record the version |
| G10 | `node scripts/check-served.mjs oja production`; G1's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-production/_headers` | read | every file as built; both pages byte for byte the same; every rule served. Else undo. **Start at least 60 s after G9** |
| **G11** | together: `node scripts/check-served.mjs oja production --watch`, and 5 s later `npm run deploy:oja -- production --confirm-production` | **changes state**: production Oja, the new pages | as G6 |
| G12 | as G10, without comparing the pages | read | as G10 |
| G13 | `node sites/oja/tests/fake-llm.mjs 8799` runs here from now to G20; `VERIFY_ONLY=1 VERIFY_RECEIPTS=<R6, comma-separated> OJA_URL=$O OJA_DIST=dist/oja-production python3 sites/oja/tests/browser_check.py` | read (no deal) | all six older receipts valid on the new Oja: version 1 and 2, NGN, USD and USDC; 0 policy violations. Else undo |
| **G14** | `npm run deploy:tundolari -- production --confirm-production --files` | **changes state**: production storefront, the old page with the new files | record the deployment (its per-deploy address is never published). Repeat only if `pages deployment list` shows no new one |
| G15 | `node scripts/check-served.mjs tundolari production`; G1's page with `cmp`; `node scripts/check-headers.mjs $S dist/tundolari-production/_headers --site tundolari` | read | as G10. **Start at least 60 s after G14** |
| **G16** | together: `node scripts/check-served.mjs tundolari production --watch`, and 5 s later `npm run deploy:tundolari -- production --confirm-production` | **changes state**: production storefront, the new page | as G6 |
| G17 | as G15, without comparing the page | read | as G15 |
| G18 | the badge on `$O` and `$S`: read its address from the served page, then `curl -H 'accept: text/html'` that address | read | both lead to `$A/`, which answers with the page, not JSON |
| G19 | together: `gh workflow run load-check.yml --ref main -f where=production`; `gh workflow run conformance.yml --ref main` | read: GitHub runners visit the public sites | all four pages within their sizes and times (staging at `C`: 62.9, 88.7, 53.8 and 59.7 KB); production Oja PASS with "2 agents: oja_steward, oja_dealer" |
| G20 | `SHOP_URL=$S OJA_URL=$O SHOP_DIST=dist/tundolari-production OJA_DIST=dist/oja-production BROWSERS="chromium firefox webkit" python3 sites/tundolari/tests/cross_site_check.py`; `node <agentic-web>/conformance/check_site.mjs $S/ --chrome /usr/bin/google-chrome` | read: a market read, no deal. From here, because `cross-site.yml` visits staging only | "CROSS-SITE CHECK OK" in each; Result: PASS |
| G21 | full verify; `node scripts/check-receipts.mjs production rct_VJXtQOeDgBoOXDVB=1:NGN:91200 rct_xmZns5fu-GWyczeM=1:NGN:160000 rct_VbApD2IV1acdoED_=2:NGN:91200 rct_teq9yHBcimqPq7mr=2:USD:42.24 rct_LkBAHAAlSPlyU8uZ=2:USDC:11.84 rct_KF7Qt8z4X2JKeTrT=2:NGN:160000` | read | `ok`, `done`, still `n` events unless a visitor dealt meanwhile; six valid |

**A deploy that fails on the network** is repeated only after `/health` (arbiter) or the list of deployments shows that no new version came.

**Every check starts at least 60 s after the deploy before it** (G5, G7, G10, G12, G15, G17), because for some seconds both versions answer: on staging, a header check started too early met a 404 (J5).

**Stop** at the first unexpected result, and report. A read that fails on the network may be repeated; every output is kept. A watch that ends without having seen the old page is reported and isn't a failure: G7, G12 or G17 decide. A time over its limit in G19: stop and report, no undo. Not between 01:55 and 02:10 UTC. Any step not listed here is named before it is run, even a read. A short report after each site.

## Undo (only after a failed check, with your approval)

| After | Back to | Command |
| --- | --- | --- |
| G4 | `af3841d8-5bea-4c60-a3e9-3661e69ae789` | `(cd arbiter && npx wrangler rollback <version> --env production -m "undo G4" -y)`. A version with files back to one without was tried on staging (Y11) |
| G6 | G4's version: no page, the same data | the same command |
| G9 | `4e7f81ca-cd9b-4cdf-a7bf-f27977f2e0f3` | `(cd sites/oja && npx wrangler rollback <version> --env production -m "undo G9" -y)` |
| G11 | G9's version: the old pages with both pages' files | the same command |
| G14 | G2's deployment: the old page | in the Cloudflare dashboard, roll the project back. **Or, without the dashboard:** `npx wrangler pages deploy $U/f4049b1 --project-name tundolari-foodstuff --branch main --commit-hash f4049b1ea6b67aefa5a822aa9c6a012babdf20c9 --commit-dirty=false` |
| G16 | G14's deployment: the old page with both pages' files | in the dashboard, as for G14. **Or, without it:** the same command with `$U/g14` and `--commit-hash <C>`. After that, `$U/f4049b1` as for G14 only if the owner asks for it, at least 60 s later |

**Never past the first step's version in one go**, and **the sites before the arbiter**: once a badge is live, the arbiter's page must stay. No step changes data, so there is nothing else to undo.

**The storefront without the dashboard** (`U=$E/undo-storefront`; wrangler can't roll a Pages project back, but it can publish the old folder again as a new deployment):

- **`$U/f4049b1`** is `f4049b1`'s storefront for production, built offline on 29 Dec, twice with the same result: 57 served files, as many as the deploy of 24 Dec uploaded.
- **Two things to do in the run, neither changes a site:** after G1, `bash $U/compare.sh $S $U/f4049b1` (read: is this folder, byte for byte, what production serves now? 57 of 57, else stop). Right after G14, `cp -r dist/tundolari-production $U/g14` (a local copy of what G14 published; G16's build overwrites it).
- **Why G16 goes back to G14's folder first:** `f4049b1`'s folder lacks the new page's files, which a visitor with the new page open may still ask for.
- **The check after it,** at least 60 s later: `compare.sh $S` with the folder published. Then the headers: for `f4049b1` with its own checker, `node $U/source/scripts/check-headers.mjs $S $U/f4049b1/_headers --site tundolari`, because `C`'s expects the new files; for `g14` as in G15.
- **Rehearsed** on this machine with wrangler's local Pages server: 57 of 57 files, and every header rule but one local difference (`/_headers` itself answers 502 there; on Cloudflare it was 404 on 24 Dec). The deploy command itself was not run: wrangler has no dry run for it. Its form is the one that G14 and G16 use.

## Not shown by this list

- A deal made on production's new Oja (see above).
- The spec §6 interoperability cases on production: they ran on staging, on the same files (H18, and J15 with #78).
- A real model on production: your own run on staging, 29 Dec, is the evidence.
