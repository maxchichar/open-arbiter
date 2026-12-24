# Staging: Oja (slice 3b), then the arbiter (slice 3a), then the export listings (approved and run on 24 Dec 2026: `evidence/staging-3ab/summary.md`)

**What ships, in this order (owner's rule, 24 Dec: Oja before the arbiter):**
1. **Oja (#38, Worker `oja-staging`).** It verifies version 2 receipts before any exist, and still verifies version 1.
2. **The arbiter (#37, Worker `open-arbiter-staging`).** Mandates name a currency, and receipts become version 2 (currency id and decimals signed).
3. **Okapemi Provisions' two export listings, by the seed:**
   - sesame, USD 45.00 a bag;
   - shea butter, USDC 12.50 a tub, both "(export price)";
   - their floors are the public fixtures in `demo-catalog.json`, which are used only locally and on staging.

**What doesn't ship:**
- no migration (0005 is already applied, staging-0005 run);
- no secret, KV or key change;
- no new Cloudflare resource;
- no storefront deploy;
- nothing on production.

**From:** `C`, the merge commit of this list's PR, with CI green. If #40 (Oja's refusal messages) is merged before `C`, it ships with Oja in N4, and N0 says so.

**Names:**
- `A=https://open-arbiter-staging.openarbiter.workers.dev`
- `O=https://oja-staging.openarbiter.workers.dev`
- `S=https://tundolari-foodstuff-staging.pages.dev`
- `K=~/.config/open-arbiter/staging`

**Evidence goes outside the repo until N10:** `E=~/oa-evidence/staging-3ab`. The staging-0005 run's first arbiter deploy was labelled `-dirty` only because its evidence folder was inside the tree. After N18, `E` is copied to `docs/rpi/multi-currency/evidence/staging-3ab/`.

Every step is saved with `node scripts/save-output.mjs $E/<step>.txt -- <command>`, unfiltered, except `deployments list` (its output names the account's author). The account id comes from the scratch `s15.sh` line, never printed.

**Earlier receipts (version 1, on staging), checked on the new Oja before and after the arbiter deploy:**
- `rct_I4lxJlRvDzi6qMkK`: mechanism 3.0.0, signed by the retired key `685a95f24d5c71f5` before its `retired_at`;
- `rct_7n75zGXDVs-NFxak`: 3.0.0, key `07b28474641bdfb3`;
- `rct_v_1WoCDebTJ2qMmu`: 4.0.0 (`72509ca`), key `07b28474641bdfb3`.

## Steps

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| N0 | `git rev-parse HEAD origin/main`; `git status --porcelain`; `gh run list --commit <C full sha> --workflow ci` | read | HEAD = origin/main = `C`, clean, CI success. Else stop |
| N1 | `curl -sS $A/health`; `(cd arbiter && npx wrangler deployments list --env staging)` and `(cd sites/oja && npx wrangler deployments list --env staging)` (not saved; ids only) | read | arbiter `136d09d4-1ef8-465d-aa96-cd0bdcd50002`, git `72509ca…`, mechanism 4.0.0, migrations 0005/0005, kid `07b28474641bdfb3`. Record `<arbiter-previous>` (= `136d09d4…`) and `<oja-previous>`, the rollback targets. Else stop |
| N2 | `curl -sS -H "Origin: https://example.com" "$A/v1/catalog"` (follow `next`); `curl -sS $A/v1/audit/checkpoint`; full verify (`bash -c 'curl -sS -H @<(printf "authorization: Bearer %s\n" "$(cat $K/admin-token)") "$A/v1/audit/verify?full=1"'`) | read | 8 items, 3 sellers, all NGN; checkpoint `ok`; verify `ok`, `done`. Record the event count |
| N3 | `ls arbiter/migrations`; `(cd arbiter && npx wrangler d1 migrations list open-arbiter-staging --env staging --remote)` | read | the folder ends at `0005_currency.sql`; "No migrations to apply". Else stop: this list carries no migration |
| N4a | `npm run deploy:oja -- staging --dry-run` | read: build and agreement checks | config, manifest and `_headers` agree; `connect-src` has `$A`; `BRIDGE_CALLERS` is exactly `$S`. Else stop |
| **N4** | `npm run deploy:oja -- staging` | **changes state**: staging Oja | record the version. A code deploy may be repeated as is |
| N5 | `curl -sS $O/js/config.js \| cmp - dist/oja-staging/js/config.js`, the same for `js/money.js`, `js/market.js`, `oja_market.network.json` and `runtime/README.md`; `node scripts/check-headers.mjs $O dist/oja-staging/_headers` | read | all equal; every rule served. Wait 30 s and repeat once, then stop; undo UO |
| N6 | `VERIFY_ONLY=1 VERIFY_RECEIPTS=rct_I4lxJlRvDzi6qMkK,rct_7n75zGXDVs-NFxak,rct_v_1WoCDebTJ2qMmu OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | read (no deal) | each "Valid: signed by the arbiter … (currency NGN, iso4217:NGN, 2 decimals)"; 0 CSP violations; "VERIFY ONLY OK". Else stop; undo UO |
| N7 | `node sites/oja/tests/fake-llm.mjs 8799 &`, then `OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` (no screenshot directory) | **changes state**: two simulated NGN deals | the new Oja against the current arbiter. OK; manual Zuvaleko ₦94,400 and Tundolari ₦96,000; agent Tundolari ₦166,400 and Okapemi ₦169,600 (plus Zuvaleko from 72 h); "USD deal: sesame-25kg is not listed …, skipped", the same for USDC; 0 violations. Record both receipt ids. Else stop; read the printed terms and refusal code; undo UO |
| N8 | `curl -sS $A/v1/receipts/<each N7 id>` | read | `receipt.version` 1, `currency` NGN, `mechanism.version` 4.0.0, `key_id` `07b28474641bdfb3` |
| N9 | `npm run deploy:arbiter -- staging --dry-run` | read | builds; bindings as in staging-0005 M7 |
| **N10** | `npm run deploy:arbiter -- staging` (clean tree: `git status --porcelain` empty first) | **changes state**: staging arbiter | record the version. A code deploy may be repeated as is |
| N11 | `curl -sS $A/health` | read | ok; `version.git` = `C` (no `-dirty`), mechanism 4.0.0, migrations 0005/0005, kid `07b28474641bdfb3`, `schema: ok`. Else undo UA |
| N12 | full verify and checkpoint (as N2) | read | `ok`, `done`, the count from N2 + 8 |
| **N13** | `sh -c 'ADMIN_TOKEN="$(cat $K/admin-token)" SEED_KEYS_OUT=$K/seed-keys.json node arbiter/scripts/seed.mjs $A "" $O --seller-origin tundolari-foodstuff=$S'` | **changes state**: two listings for Okapemi Provisions (`sesame-25kg` USD, `shea-butter-1kg` USDC) | the two created (two `LISTING_SEALED` events), nothing else written; Tundolari's page stays `$S`. On a failure: read the catalogue first (the seed is idempotent and may be run again) |
| N14 | the N13 command with `--expect-unchanged`; the catalogue (as N2) | read | exit 0, nothing written. 10 items: the 8 NGN ones unchanged, sesame USD list 45.00, shea butter USDC list 12.50, both Okapemi, "(export price)" in the titles |
| N15 | `VERIFY_RECEIPTS=rct_I4lxJlRvDzi6qMkK,rct_7n75zGXDVs-NFxak,rct_v_1WoCDebTJ2qMmu,<N7 ids> OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` (scripted model on 8799) | **changes state**: four simulated deals (NGN ×2, USD, USDC) | earlier receipts all Valid. NGN as in N7. USD offer `$42.24`, receipt "(currency USD, iso4217:USD, 2 decimals)". USDC offer `11.68 USDC`, receipt "(currency USDC, eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913, 6 decimals)". 0 violations. Else stop; undo UA, then UO if needed |
| N16 | `curl -sS $A/v1/receipts/<each N15 id>`; full verify | read | `receipt.version` 2 with `currency`, `currency_id` and `currency_decimals` matching each deal; `key_id` `07b28474641bdfb3`; verify `ok`, `done`, N12's count + 18 (2 listings, 4 deals × 4) |
| N17 | `gh workflow run conformance.yml --ref main`, then `gh run watch <id> --exit-status` | read (GitHub runner) | PASS; staging "2 agents: oja_steward, oja_dealer"; production unchanged |
| N18 | `gh workflow run cross-site.yml --ref main`, then `gh run watch <id> --exit-status` | read (GitHub runner, deployed staging pair, scripted model) | PASS in Chrome, Firefox and WebKit; the storefront reads the market through Oja, now with 10 items |

## Stop and retry

- Stop at the first unexpected result, and keep the error text.
- Code deploys (N4, N10) may be repeated as they are.
- Before repeating N13, read the catalogue to see what was written.
- Not between 01:55 and 02:10 UTC (the daily checkpoint).

## Undo (part of this list, used only after a failed check; **arbiter first, then Oja**)

- **UA:** `(cd arbiter && npx wrangler rollback <arbiter-previous> --env staging -m "undo slice 3a deploy" -y)`, then health shows `72509ca`.
  - Rolling back needs no schema change: `72509ca` runs on 0005.
  - The export listings stay. That arbiter makes NGN mandates only, and its mechanism prices a mandate only against listings in its own currency, so they get no offers.
  - Deleting a listing needs separate approval.
- **UO:** `(cd sites/oja && npx wrangler rollback <oja-previous> --env staging -m "undo slice 3b deploy" -y)`.
  - Only after UA if any version 2 receipt exists. The old Oja would show a USD or USDC receipt in naira, although its signature still verifies.
- Restores (R7) and deletes need separate approval. The simulated deals stay in the public log.

## Production (later, A-approval)

The same order holds in every production list that ships both: Oja first, the earlier production receipts verified on it (`VERIFY_ONLY=1`), then the arbiter, then the seed; undo arbiter first. See `docs/rpi/sprint-1/production-end-of-sprint-commands.md` and the multi-currency plan.
