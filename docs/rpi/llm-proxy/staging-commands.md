# The free model on staging: command list

**For approval. Nothing of it is done, and nothing is created before these** (owner, 30 Dec 2026): Google billing is on with a budget alert **and a monthly spend cap**, you have run the cost measurement, and you have approved this list with its numbers. Also decided: **separate keys for staging and production**, and **the free model goes off on staging as soon as its cost there is measured** (F21).

**What it makes:** one new Worker, `oja-llm-staging`, with its own database and two secrets, and a new version of staging Oja whose chat works without a key. The arbiter, the storefront and production don't change.

**Money:** Google bills you. Three limits, from the inside out: the Worker's own caps ($2 a day for the site, $0.20 a day for one address), Google's monthly spend cap (about $10 for staging; production gets about $30), and the prepaid balance.

**Names:** `L=https://oja-llm-staging.openarbiter.workers.dev`, `O=https://oja-staging.openarbiter.workers.dev`, `A=https://open-arbiter-staging.openarbiter.workers.dev`, `K=~/.config/open-arbiter/staging`, `E=~/oa-evidence/staging-free-model`. Every step is saved with `save-output.mjs`. `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. Steps in **bold** change state.

## 1. Your part, before you approve

| Step | What | Good to know |
| --- | --- | --- |
| Y1 | In Google AI Studio: a project for staging alone, with billing on | New accounts usually pay in advance, at least $5. **The balance is shared by every project on the same billing account. At $0 all their keys stop, production's too** ([billing](https://aistudio.google.com/docs/billing)) |
| Y2 | **The alert.** Google Cloud console: Billing, Cost management, Budgets & alerts, Create budget: about $10 a month for this project | **It only sends a message; it doesn't stop spending** ([budgets](https://docs.cloud.google.com/billing/docs/how-to/budgets)). The first one can take hours |
| Y3 | **The monthly spend cap.** Google AI Studio, with this project chosen: Spend, Monthly spend cap, Edit spend cap: about $10 | This one does stop it. Google calls it experimental and about 10 minutes late, so a little more than $10 can be spent ([billing](https://aistudio.google.com/docs/billing)) |
| Y4 | **A key for staging alone**, made in that project. Production gets another one, in a project of its own; neither is ever used for the other. The API keys page must show it as limited to the Gemini API ([keys](https://ai.google.dev/gemini-api/docs/api-key)). Save it: `(umask 077; cat > ~/.config/open-arbiter/staging/provider-key)`, paste, Enter, Ctrl-D | Never in the chat, a file of the repository or a screenshot. `wc -c` on the file shows its length only. The secret scan knows Google's keys since #90 |
| Y5 | The measurement, with staging's key, in `~/open-arbiter/.claude/worktrees/p57-proxy`: `node arbiter/scripts/worker-harness.mjs --port 8787 measure`. It asks for the key without showing it. Make the one deal it describes in your browser, then press Enter | Runs on this computer and publishes nothing. At most $0.20 a run, because the cap for one address holds here too. The numbers are saved in `~/oa-evidence/llm-proxy/` |
| Y6 | Tell me that Y1 to Y5 are done. I put the numbers here and in the plan; you approve the list or change it | |

**The measurement's numbers:** not run yet.

| | Measured | If not |
| --- | --- | --- |
| A deal (a bid and a purchase) costs | | over 2 cents, one address gets fewer than 10 deals a day: we look at the caps again |
| Every call answered and counted | | any `uncounted`: stop, because the caps would then count the highest possible cost |
| Thinking is in Google's count | | if only in the total, the Worker already counts it |
| The slowest call | | 90 s is the limit for all calls of one message |

## 2. After your approval: preparing, then the merge

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| F0 | in `llm-proxy/`: `npx wrangler d1 list`; `npx wrangler deployments list --env staging` | read | no `oja-llm-staging` in either |
| **F1** | `(umask 077; set -o noclobber; openssl rand -hex 32 > $K/ip-salt)` | a local file | it refuses to overwrite one |
| **F2** | in `llm-proxy/`: `npx wrangler d1 create oja-llm-staging --location weur < /dev/null` | **changes state**: an empty database | its id. After a network error: `d1 list` first, never a second `create` |
| F3 | the id into `llm-proxy/wrangler.toml`, commit, push, CI | repository only | green. Then I ask you for the merge of #80; `D` = the head of `main` after it |

## 3. After the merge

**The versions and the folder below are those of 30 Dec 2026.** The arbiter on staging changes before this list runs (the new page and the quantity cap), and `main` has moved. I read them again when the measurement's numbers go in.

| Step | Command | Effect | Expected; else stop |
| --- | --- | --- | --- |
| F4 | HEAD = `origin/main` = `D`, clean; CI on `D`; `npm ci`; `npm audit`; `npm run design -- --check` | read; installs packages here | clean, green, 0 advisories |
| F5 | `curl $A/health`; full verify; save `$O/` and `$O/vendor`; in `sites/oja/`: `npx wrangler deployments list --env staging` | read | healthy at `8fae1a1`; `ok`, event count `n` (294 on 29 Dec); Oja `feddc331-2abe-4487-b95a-7de1f9ef047e`, the undo target |
| F6 | `npm run deploy:llm -- staging --off --dry-run`; `npm run deploy:oja -- staging --files --dry-run` | read: uploads nothing | `DAILY_USD` is `0`; the new folder is `/v/c6cb5afdbd9de86b/` (computed with `main` at `ede1357`; again if `main` has moved); no production value in the build |
| **F7** | in `llm-proxy/`: `npx wrangler d1 migrations apply oja-llm-staging --remote --env staging` | **changes state**: two tables in the new, empty database | `npx wrangler d1 migrations list oja-llm-staging --remote --env staging`: none pending |
| **F8** | in `llm-proxy/`, one at a time: `npx wrangler secret put PROVIDER_KEY --env staging < $K/provider-key`; `npx wrangler secret put IP_SALT --env staging < $K/ip-salt` | **changes state**: the first also makes an empty Worker | `npx wrangler secret list --env staging`: both names, no value |
| **F9** | `npm run deploy:llm -- staging --off` | **changes state**: the Worker, **switched off** | record the version |
| F10 | at least 60 s after F9: `node docs/rpi/llm-proxy/refusals.mjs $L $O off` | read; Google is not asked | `REFUSALS OK`; `git` is `D`, `open` is false |
| **F11** | `npm run deploy:oja -- staging --files` | **changes state**: the old pages with the new files | record the version |
| F12 | at least 60 s after F11: `node scripts/check-served.mjs oja staging`; F5's two pages with `cmp`; `node scripts/check-headers.mjs $O dist/oja-staging/_headers` | read | every file as built; both pages the same; no finding |
| **F13** | together: `node scripts/check-served.mjs oja staging --watch` **without a time limit around it**, and 5 s later `npm run deploy:oja -- staging` | **changes state**: the new pages | record the version; no file missing or of another version |
| F14 | at least 60 s after F13: as F12, without comparing the pages | read | as F12; `$L` is in the policy of the page with the chat, and of no other |
| F15 | `FREE_MODEL=off SITE_URL=$O python3 sites/oja/tests/free_model_check.py` | read; three messages, each refused before Google | in Chromium, Firefox and WebKit the chat says that the free model is off and how to go on with a key; 0 policy violations. **The kill switch, seen from the page** |
| F16 | `VERIFY_ONLY=1 VERIFY_RECEIPTS=$R OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | read | all valid; 0 policy violations |
| **F17** | `npm run deploy:llm -- staging`; at least 60 s later `node docs/rpi/llm-proxy/refusals.mjs $L $O on`, then **the count** below | **changes state**: switched on. The requests are refused before Google | `REFUSALS OK`; 0 calls, unless somebody else has used the chat |
| F18 | **the live log** (below) | read | connected. It ends after 15 minutes: started again before F19 if you need more time, and always before F22 |
| **F19** | **You**, in a private window at `$O/#assistant`: "I need 1 bag of beans within 120 hours and won't pay more than 118,000 naira in total.", confirm; then "Accept the cheapest offer.", confirm | **changes data**: about 10 calls on your key, one simulated deal | offers, two dialogs, a receipt with "Signature verified". Read the note beside the chat: it tells visitors who sees what they type. Tell me the times and anything odd |
| F20 | **the count**; add up `usd` in the live log | read | both sums the same; every call `ok` and none open; the cost near Y5's; no address, key or text of a message in the log. **This is staging's measurement** |
| **F21** | **at once:** `npm run deploy:llm -- staging --off`; at least 60 s later `refusals.mjs $L $O off`, then **the count** | **changes state**: switched off, and it stays off | `REFUSALS OK`; no call since F20, unless somebody else has used the chat. Any further try on staging needs your word |
| **F22** | `node sites/oja/tests/fake-llm.mjs 8799` here, then `OJA_URL=$O OJA_DIST=dist/oja-staging python3 sites/oja/tests/browser_check.py` | **changes data**: four simulated deals on a visitor's own key, answered by the scripted model | every receipt valid; 0 policy violations; **no line in the live log while they run**: a visitor with a key never calls the free model |
| F23 | together: `cross-site.yml`, `load-check.yml -f where=staging`, `conformance.yml`, all with `--ref main` | read | green; X5b is the known gap; Oja's page within 95 KB (89.5 on 29 Dec) |
| F24 | full verify; `check-receipts.mjs staging` with the five new receipts; `curl $L/health` | read | `ok`, `n + 20` events unless somebody dealt meanwhile; five valid; `open` is false |

**The count**, in `llm-proxy/`: no address and no hash in it.

```shell
npx wrangler d1 execute oja-llm-staging --remote --env staging --json --command "SELECT COUNT(*) AS calls, SUM(cost_nusd IS NULL) AS open, SUM(COALESCE(cost_nusd, held_nusd)) / 1e9 AS usd FROM calls"
```

**The live log**, in `llm-proxy/`. Cloudflare's lines hold the caller's address, so only our own lines are kept. It ends by itself after 15 minutes (exit 124), or when I stop it.

```shell
bash -o pipefail -c "timeout 900 npx wrangler tail --env staging --format json | jq --unbuffered -rc '(.logs[].message[]), (.exceptions[]? | \"EXCEPTION \" + .name)'"
```

## Rules

- **Stop at the first unexpected result, and report.** Any undo needs your approval at the time, **except one: I switch the free model off at once (`--off`) if it spends unexpectedly**, and tell you. By approving the list you approve that.
- A read that fails on the network may be repeated; every output is kept. A write is repeated only after a read shows that it didn't happen: the deployments list, `d1 list`, `migrations list`, `secret list` or the count.
- F19 is never repeated without looking: a failed message may have cost money, and a deal may have gone through.
- **Not between 01:55 and 02:10 UTC.** Any step not listed here is named before it is run.

## Undo

| What | How |
| --- | --- |
| **Stop the spending at once** | `npm run deploy:llm -- staging --off`. Without this computer: Cloudflare dashboard, `oja-llm-staging`, Settings, `DAILY_USD` = `0`; or delete the key in Google AI Studio |
| F13, after a failed check, with your approval | in `sites/oja/`: `npx wrangler rollback <F11's version> --env staging -m "undo" -y`. Never past it in one go |
| F11, or after F13's undo | the same with F5's version |
| F2, F7, F8, F9 | they can stay: without F17 the Worker spends nothing. Deleting the Worker, its database or a secret is a decision of its own |

## Not shown until this runs

- Google's real answers on a deployed Worker: token counts, signatures, a real 429 or 503. Y5 shows the first two on this computer.
- `refusals.mjs` was rehearsed on a local Worker ([output](evidence/refusals-rehearsal.txt)), and F15's check too ([output](evidence/free-model.txt)). The live log's command was tried only on a made-up line.

After F24 a short report follows. Staging Oja keeps its new page: without a key, its chat says that the free model is off and how to go on with one. Then the [production list](production-commands.md) comes to you with staging's numbers.
