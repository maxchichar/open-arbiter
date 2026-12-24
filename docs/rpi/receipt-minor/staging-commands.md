# Staging: Oja, then the arbiter, for `total_minor` in version 2 receipts (approved and run on 24 Dec 2026: `evidence/staging/summary.md`)

**What ships, in this order:**
1. **Oja (Worker `oja-staging`):** reads a receipt's amounts by its version.
2. **The arbiter (Worker `open-arbiter-staging`):** version 2 receipts sign `total_minor`, `list_total_minor`, `unit_step_minor` and `grid_step_minor`.

**What doesn't ship:** no migration, seed, listing, secret, key or KV change; no storefront deploy; nothing on production.

**From:** `C`, the merge commit of this list's PR, with CI green.

**Names:**
- `A=https://open-arbiter-staging.openarbiter.workers.dev`
- `O=https://oja-staging.openarbiter.workers.dev`
- `K=~/.config/open-arbiter/staging`
- `E=~/oa-evidence/staging-minor`, outside the repo until T9, so the arbiter's version isn't labelled `-dirty`; then copied to `docs/rpi/receipt-minor/evidence/staging/`

**Receipts:**
- `V1`, the three version 1 receipts:
  - `rct_I4lxJlRvDzi6qMkK`: ₦94,400, 3.0.0, the retired key;
  - `rct_7n75zGXDVs-NFxak`: ₦169,600, 3.0.0;
  - `rct_v_1WoCDebTJ2qMmu`: ₦163,200, 4.0.0.
- `EARLY`, version 2 from before the rename:
  - `rct_4zu8Jmy-WZbUNbpd`: ₦94,400;
  - `rct_rdTmGnhM9rFyBKrR`: ₦163,200;
  - `rct_aa_hUl4hpBW9bw7e`: $42.24;
  - `rct_bgfAGGLIqPrC8Q_H`: 11.68 USDC.

**How each step runs:** `node scripts/save-output.mjs $E/<step>.txt -- <command>`, unfiltered, except the two `deployments list` reads (their output names the account's author). `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. `NODE_OPTIONS=--network-family-autoselection-attempt-timeout=3000` is set, because Node otherwise allows 0.25 s per connection attempt, which this line often exceeds. Python is the scratch venv with Playwright 1.65.2.

## Steps

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| T0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <C> --workflow ci` | read | HEAD = origin/main = `C`, clean, CI success. Else stop |
| T1 | `curl -sS $A/health`; `npx wrangler deployments list --env staging` in `arbiter/` and in `sites/oja/` (not saved; ids only) | read | arbiter `34f9c62b-cbf2-4fe8-9bbd-bd89db33735c`, git `243b99c…`, 4.0.0, 0005/0005, kid `07b28474641bdfb3`; Oja `beccc67b-764b-4251-b129-974d737d859a`. These are the rollback targets. Else stop |
| T2 | the catalogue; full verify (`/v1/audit/verify?full=1`, the admin token in a header read from its file); checkpoint | read | 10 items; `ok`, `done`; 158 events, or more if staging was used since. Record the count `n` |
| T3 | `node scripts/check-receipts.mjs staging <V1, each =1:NGN:<amount>>` | read | exit 0: the baseline before anything changes |
| T4a | `npm run deploy:oja -- staging --dry-run` | read | config, manifest and `_headers` agree; `BRIDGE_CALLERS` is exactly the staging storefront. Else stop |
| **T4** | `npm run deploy:oja -- staging` | **changes state**: staging Oja | record the version. May be repeated as is |
| T5 | served `js/config.js`, `js/money.js`, `js/market.js`, `oja_market.network.json` and `runtime/README.md` compared with `dist/oja-staging`; `node scripts/check-headers.mjs $O dist/oja-staging/_headers` | read | all equal; every rule served. Wait 30 s and repeat once, then stop; undo UO |
| T6 | `VERIFY_ONLY=1 VERIFY_RECEIPTS=<V1, EARLY> OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | read (no deal) | all seven "Valid: signed by the arbiter", each with the amount above in its own currency; 0 CSP violations; "VERIFY ONLY OK". Else stop; undo UO |
| T7 | `npm run deploy:arbiter -- staging --dry-run` | read | builds; bindings as in N9 of the last run |
| **T8** | `npm run deploy:arbiter -- staging`, from a clean tree | **changes state**: staging arbiter | record the version. May be repeated as is |
| T9 | `curl -sS $A/health`; full verify; checkpoint | read | git = `C` (no `-dirty`), 4.0.0, 0005/0005, kid `07b28474641bdfb3`, `schema: ok`; verify `ok`, `done`, still `n` events. Else stop; undo UA |
| **T10** | `VERIFY_RECEIPTS=<V1, EARLY> OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` (scripted model on 8799, no screenshots) | **changes state**: four simulated deals (NGN ×2, USD, USDC) | the seven receipts Valid as in T6. Manual NGN: Zuvaleko ₦94,400 and Tundolari ₦96,000. Agent NGN: Tundolari ₦166,400 and Okapemi ₦169,600, plus Zuvaleko ₦163,200 from 72 h. USD `$42.24`; USDC `11.68 USDC`. 0 violations. Else stop; undo UA |
| T11 | `node scripts/check-receipts.mjs staging <T10 manual>=2:NGN:94400 <T10 USD>=2:USD:42.24 <T10 USDC>=2:USDC:11.68 <T10 agent>=2:NGN:<its printed total>` | read | exit 0. This is the field check: version 2; the four `*_minor` amounts present and no `*_cents`; `currency_id` and `currency_decimals` equal to the signed table; the signature valid under the pinned key. Else stop; undo UA |
| T12 | the T3 command again | read | exit 0: **the three version 1 receipts still verify**, with the same amounts |
| T13 | `node scripts/check-receipts.mjs staging rct_bgfAGGLIqPrC8Q_H` | read | exit **1**, with "version 2 has total_cents": the field check does tell the old form from the new one. This early receipt stays valid on the page (T10) |
| T14 | full verify | read | `ok`, `done`, `n` + 16 (4 deals × 4 events) |
| T15 | `gh workflow run conformance.yml --ref main` and `gh workflow run cross-site.yml --ref main`, together; `gh run watch <id> --exit-status` for each | read (GitHub runners) | PASS: staging "2 agents: oja_steward, oja_dealer", production 1 agent (unchanged); the two-site check in Chromium, Firefox and WebKit |

## Stop and retry

- Stop at the first unexpected result, and keep the error text.
- A read that fails on the network may be repeated; both outputs are kept.
- T4 and T8 may be repeated as they are.
- T10: read its output before any repeat, because deals already made stay. If it stops on refusal code `identical_terms`, that request wrote nothing (its random deadline repeated an earlier one) and T10 may be run once more. Then `n` + 16 in T14 grows by 4 for each deal the first run made.
- Not between 01:55 and 02:10 UTC (the daily checkpoint).

## Undo (part of this list, used only after a failed check; **arbiter first, then Oja**)

- **UA:** `(cd arbiter && npx wrangler rollback 34f9c62b-cbf2-4fe8-9bbd-bd89db33735c --env staging -m "undo total_minor" -y)`, then health shows `243b99c`. New receipts are the early form again, which the new Oja reads.
- **UO:** `(cd sites/oja && npx wrangler rollback beccc67b-764b-4251-b129-974d737d859a --env staging -m "undo receipt reader" -y)`. Only after UA. The old Oja would show no amount (NaN) for a receipt with `total_minor`, although its signature still verifies.
- Restores and deletes need separate approval. The simulated deals stay in the public log.
