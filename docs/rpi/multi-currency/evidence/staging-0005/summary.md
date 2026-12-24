# Staging: migration 0005 and the arbiter deploy, run of 24 Dec 2026 (from `72509ca`)

List: `docs/rpi/multi-currency/staging-0005-commands.md`, approved by the owner on 24 Dec. Every step is saved here with its exit status, except M2b (its output names the account's author).

| Step | Result |
| --- | --- |
| M0 | HEAD = origin/main = `72509cafb317145a2e3b8714435eb780f2565620`, clean, CI run 51505491990 success |
| M1 | `b72389a`: PASS, 260 of 260, the three named own-tree skips |
| M2 | ok; Worker `e5974407-774f-4b3a-b47e-09f097f1c898`, `b72389a`, mechanism 3.0.0, migrations 0004/0004, kid `07b28474641bdfb3` |
| M2b | (not saved) newest deployment `e5974407-…` at 100%, 2026-12-20T19:42Z: the rollback target. The first try failed (wrangler could not refresh its login; a network error); the read-only retry worked |
| M3 | 8 items, 3 sellers, every item NGN, one page; checkpoint `ok`, `last_seq` 119 |
| M4 | full verify `ok`, `done`, 120 events |
| M5a | bookmark `0000004b-00000000-0000514b-2a9dcc690971f907b630be4328aeb510`; premigrate: no findings; nothing applied |
| M5 | bookmark (same id: nothing written in between), check clean, `0005_currency.sql` applied (12 commands), exit 0 |
| M6 | no migrations to apply; old Worker on the new schema: `ok`, latest 0004, applied 0005, `schema: ok` |
| M7 | deploy dry run builds |
| M8 | deployed version `c665bb8a-2ab9-4850-8fc1-240be9690872`, exit 0 |
| M9 | **differed:** `version.git` `72509ca…-dirty`. The tree's only change was this folder of evidence (untracked), so the code was `72509ca`, but the label was not. |
| M8b | M8 repeated as-is (code deploys may be) from a clean tree (this folder moved out for the deploy and back): version `136d09d4-1ef8-465d-aa96-cd0bdcd50002`, exit 0 |
| M9b | ok; Worker `136d09d4-…`, git `72509cafb317145a2e3b8714435eb780f2565620`, mechanism 4.0.0, migrations 0005/0005, kid `07b28474641bdfb3` (the pinned one), `schema: ok` |
| M10 | full verify `ok`, `done`, 120 events; checkpoint `ok` |
| M11 | **failed, stopped here.** The Oja dist was built (exit 0). The manual deal matches the baseline (Zuvaleko Grains ₦94,400, Tundolari Foodstuff ₦96,000), and its receipt `rct_nKrnmKYJSCwVebNO` shows "Signature verified" with the pinned key. The assistant's rice request then got no offers: "Locator expected to contain text 'Which one'. Actual value: No agreement this time. {…}". |
| M11, check | full verify `ok`, `done`, **124** events = 120 + the manual deal's 4. The assistant's request wrote nothing: it was refused before the insert, not priced. |
| M11, read | earlier rice ×2 negotiations from this IP (no sellers named) used 30, 32, 36, 47, 60, 63 and 67 hours; a live run draws 25 to 71. A repeat is refused as identical terms (409) before any write. That fits, but is not proven, since this run's hours were not printed. |
| M12, M13 | not run |

## Which rule refused the assistant's request (read-only, owner's step 1, 24 Dec)

- **Not the daily cap.** This IP had 3 rice mandates in the last 24 h (`rice_last_24h`: 3, terms 2×/47 h, 2×/63 h, 2×/32 h, all sellers), against `MANDATES_PER_ITEM_PER_DAY` = 20 (`M11-diagnose-daily-cap.txt`). The first two tries of that read failed on the network ("fetch failed"; TLS to Cloudflare dropped for a few minutes, 04:20 to 04:27 UTC); the third worked.
- **Nothing was written for it.** Events 121 to 124 are the manual garri deal (125 h): MANDATE_CREATED, BARGAINING_RESOLVED, OFFER_ACCEPTED, RECEIPT_ISSUED (`M11-diagnose-events.txt`). So the refusal came before the insert.
- **Identical terms is the likely rule, not proven.** For rice ×2 with all sellers, this IP already holds 30, 32, 36, 47, 60, 63 and 67 h (`M11-diagnose-rice-terms.txt`). Identical terms are unique per caller for good, not per day. The run drew its deadline from 25 to 71 h: 7 of those 47 values (15%) repeat.
- **What can't be excluded:** the per-IP request limit (`rate_limited_ip`, 100 requests per 60 s) or an `invalid` input. The run did not print its deadline, and the scripted LLM's 120-character excerpt cut off the refusal code. The stored logs (one line per request, with its `code`) would say: the observability API refused wrangler's login token (403 Forbidden), and the dashboard (Workers & Pages → open-arbiter-staging → Logs, kept 3 days) is the owner's to read.
- The fix for the rerun: `mc-browser-check-terms` prints both deadlines and the refusal code, and draws deadlines from the whole allowed range.

State left on staging:
- the arbiter runs `72509ca` (4.0.0) on 0005;
- the NGN manual deal priced as before;
- the chain verifies.

Nothing was rolled back.

## Rerun of M11 to M13 from `5d277ad` (#39's merge commit, CI green), owner-approved, 24 Dec

| Step | Result |
| --- | --- |
| R0 | HEAD = origin/main = `5d277ad5a549908fcad87d3bc0831146ffdc1874`, clean |
| M11 | dist built (exit 0); browser check **OK**, exit 0, 0 CSP violations. Manual: garri ×2 within 1371 h, Zuvaleko Grains ₦94,400 and Tundolari Foodstuff ₦96,000 (= baseline), receipt `rct_T4Mnsr0fBKwWqa-M` "Signature verified". Agent: rice ×2 within 860 h, Tundolari ₦166,400 and Okapemi ₦169,600 (= baseline), plus Zuvaleko Grains ₦163,200 (it delivers in 72 h, so it qualifies from 72 h); the cheapest was accepted, receipt `rct_v_1WoCDebTJ2qMmu` |
| M12 | both receipts: `mechanism.version` 4.0.0 with currencies EUR, NGN, USD and USDC; `currency` NGN; `key_id` `07b28474641bdfb3` (= M2's kid). Full verify `ok`, `done`, 132 events (124 + 2 deals × 4) |
| M13 | conformance run 51521523298 on `5d277ad`: success. Staging Oja "2 agents: oja_steward, oja_dealer", Result PASS; production Oja "1 agent: oja_steward", Result PASS (unchanged) |

The staging list M0 to M13 passed. Staging's arbiter runs `72509ca` (mechanism 4.0.0) on migration 0005, Worker version `136d09d4-1ef8-465d-aa96-cd0bdcd50002`. Rollback (R3a U3) target stays `e5974407-774f-4b3a-b47e-09f097f1c898`.
