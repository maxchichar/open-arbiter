# Staging: the two redesigned sites, and the arbiter again with the new wrangler

**Written for commit `45ae5f7`, with one deploy per site.** From the commit with hashed file addresses on, each site takes two deploys (runbook R8): V4, V7 and V10 then need a `--files` step before them and a minute between. Run on 26 Dec 2026: [`staging-results.md`](staging-results.md).

**What ships, in this order:**

1. **The arbiter** (Worker `open-arbiter-staging`): the same code as after Y12, deployed once more, now with wrangler 4.172.1. This is the rerun of the staging checks for the upgrade.
2. **Oja** (Worker `oja-staging`): the new design, the "Prices by OpenArbiter" badge, the price that counts down once, the keyboard fix for Safari, the preload hints.
3. **The storefront** (Pages project `tundolari-foodstuff-staging`, branch `main`): the same, without the counting price.

The arbiter's page goes first, here and in production: the badge on both sites leads to it.

**What doesn't ship:** no migration, seed, listing, secret, key or KV change; `connect-src`, the bridge's callers and what it shares stay the same; nothing on production.

**From:** `D`, the head of `main` once #68 (keyboard), #69 (preload hints) and #70 (wrangler) are merged, with CI green. #64 to #67 are merged already. `main` stays at `D` from V0 to V16.

**Names:** `A=https://open-arbiter-staging.openarbiter.workers.dev`, `O=https://oja-staging.openarbiter.workers.dev`, `S=https://tundolari-foodstuff-staging.pages.dev`, `E=~/oa-evidence/staging-sites`, `R` = the three receipts of Y8. Each step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. The full verify reads the admin token from its file into a header.

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| V0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <D> --workflow ci`; `npm ci`; `npx wrangler --version`; `npm audit`; `npm run design -- --check` | read; installs packages here | HEAD = origin/main = `D`, clean, CI success, wrangler 4.172.1, 0 advisories, built files match. Else stop |
| V1 | `curl -sS $A/health` (now version `41204d2e-e28c-4e85-8456-7c44de778bb2`, git `0252a99`); save `$A/`, `$A/.well-known/jwks.json`, `$A/v1/catalog`; full verify | read | git = the commit of Y12, 4.0.0, 0005/0005, kid `07b28474641bdfb3`; `ok`, `done`. Record the event count `n` |
| V2 | `npx wrangler deployments list --env staging` in `arbiter/` and in `sites/oja/`; `npx wrangler pages deployment list --project-name tundolari-foodstuff-staging` | read | record the three current versions: the undo targets |
| V3 | `npm run deploy:arbiter -- staging --dry-run`; `npm run deploy:oja -- staging --dry-run`; `npm run deploy:tundolari -- staging --dry-run` | read: builds, uploads nothing | the arbiter: Y3's bindings and 14 entries. Oja: configuration, manifest and `_headers` agree. The storefront: `--project-name tundolari-foodstuff-staging --branch main`. No production address in either build |
| **V4** | `npm run deploy:arbiter -- staging` | **changes state**: staging arbiter | record the version. If it fails on the network, repeat only after `/health` still shows V1's version |
| V5 | `/health` until it shows `D` three times in a row; V1's three files compared with `cmp`; `node scripts/check-headers.mjs $A arbiter/public/_headers --site arbiter` | read | git = `D`; byte for byte the same; every rule served. Else undo U1 |
| V6 | Y8 and Y9 again: the page check in Chromium, Firefox and WebKit, each at least 60 s after the one before | read (`GET` only) | 9 of 9 each |
| **V7** | `npm run deploy:oja -- staging` | **changes state**: staging Oja | record the version. May be repeated as is |
| V8 | every file in `dist/oja-staging` that is published, compared with what `$O` serves; `node scripts/check-headers.mjs $O dist/oja-staging/_headers` | read | all equal; every rule served; unpublished paths 404. Wait 30 s and repeat once, then undo U2 |
| V9 | `VERIFY_ONLY=1 VERIFY_RECEIPTS=<R, comma-separated> OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | read (no deal) | the older receipts on the new Oja: all valid, one by the retired key; 0 policy violations. Else undo U2 |
| **V10** | `npm run deploy:tundolari -- staging` | **changes state**: staging storefront | record the deployment. Repeat only if `pages deployment list` shows no new one |
| V11 | as V8 for `dist/tundolari-staging` and `$S`; `node scripts/check-headers.mjs $S dist/tundolari-staging/_headers --site tundolari` | read | as V8. Else undo U3 |
| V12 | the badge on `$O` and `$S`: read its address from the served page, then `curl -H 'accept: text/html'` that address | read | both lead to `$A/`, which answers with the page, not JSON |
| V13 | `gh workflow run cross-site.yml --ref main`, then its result | read: a GitHub runner visits the two public sites | the storefront asks Oja after consent in Chrome, Firefox and WebKit; the spec §6 cases; upstream's checker: PASS |
| **V14** | `OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` (scripted model, no screenshots) | **changes state**: four simulated deals in staging's public log | every receipt valid; 0 policy violations |
| V15 | `LOAD_URL=$O python3 design/tests/load_check.py oja`; `LOAD_URL=$S python3 design/tests/load_check.py tundolari` | read | own files within 95 KB (`/vendor.html` 70) and 75 KB as Cloudflare compresses them. The times include this computer's real connection: over a limit is reported, and isn't a reason to undo |
| V16 | full verify; `node scripts/check-receipts.mjs staging …` for `R` and V14's four | read | `ok`, `done`; `n` + 16 events unless a visitor dealt meanwhile; all valid |

**After each deploy, wait:** for a few seconds the old and the new version both answer (seen in Y11). The checks after V4, V7 and V10 start only when the new version has answered three times in a row.

**Stop** at the first unexpected result, except the times in V15. A read that fails on the network may be repeated; every output is kept. If V14 stops after making deals, it isn't repeated: the deals stand. Not between 01:55 and 02:10 UTC.

**Not run on staging:** the accessibility, keyboard and layout checks of the two sites. They run on the same files locally and in CI; V8 and V11 show that staging serves those files.

## Undo (only after a failed check, with your approval)

| | What | Command |
| --- | --- | --- |
| U1 | the arbiter | `(cd arbiter && npx wrangler rollback <V2's version> --env staging -m "undo V4" -y)` |
| U2 | Oja | `(cd sites/oja && npx wrangler rollback <V2's version> --env staging -m "undo V7" -y)` |
| U3 | the storefront | in the Cloudflare dashboard, roll the project back to V2's deployment (wrangler has no command for it); or deploy again from V2's commit |

No data changes except V14's deals, which stay in the log.

## The owner's part, before production

**Orca, in Firefox, with a real model.** The arbiter's page has its own guide in [`../sprint-3/staging-commands.md`](../sprint-3/staging-commands.md). For the two sites, use your own key and staging only:

| Do | You should hear or see |
| --- | --- |
| Oja: press H through the page, then Tab through the form | Headings in order; each field's label; "Demo: no real payment" is read near the top |
| Ask for offers with the form | One sentence: how many offers, and the best price as its final amount, never as a moving number. **Then wait a minute:** nothing more is read. (With the version of V7, before the change of 26 Dec, Orca may read all offers again every 30 s) |
| Accept one, **with Orca still on** | The box's title, the sentence that this is binding, the details, two buttons; then the receipt. **Playwright's Firefox crashed here** when a script read one accessibility property. If yours closes, note the version from `about:support` |
| Ask the assistant for the same with your own words | It proposes a bid; nothing is sent before you press "Seal and negotiate"; it doesn't state your limit back to a seller |
| The storefront: ask for today's price of a product | A card asks before Oja is contacted; Orca reads its question. Decline once, then allow |
| In a long conversation, press Shift+Tab from the text box, then the arrow keys | The conversation gets the focus and scrolls |
| On both: the badge | "Prices by OpenArbiter", a link that opens the arbiter's page |

Anything silent, repeated or out of order is worth a note.
