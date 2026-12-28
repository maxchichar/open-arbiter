# The free model on staging: command list

**Draft, not approved, nothing of it done.** Two things come first: the owner's measurement (below), and the production run of the redesign and #78, because this branch is merged only after it.

**What it makes:** one new Worker, `oja-llm-staging`, with its own database, and a new version of staging Oja whose chat works without a key. The arbiter and the storefront don't change. **Money:** Google bills your key; at most $2 a day, $0.20 for one address.

**Names:** `L=https://oja-llm-staging.openarbiter.workers.dev`, `O=https://oja-staging.openarbiter.workers.dev`, `K=~/.config/open-arbiter/staging`, `E=~/oa-evidence/staging-free-model`. Every step is saved with `save-output.mjs`; `CLOUDFLARE_ACCOUNT_ID` is exported and never printed. Steps in **bold** change state.

## Before the merge

| Step | Who and what | Effect | Expected; else |
| --- | --- | --- | --- |
| M | **You:** `node arbiter/scripts/worker-harness.mjs --port 8787 measure` in this branch's folder: one real deal with your key | a few cents at most, on your key; nothing deployed | the cost of a deal, and whether thinking is counted. The numbers go into the plan; if a deal costs over 2 cents, we look at the caps again |
| **G** | **You, in Google AI Studio:** a project for staging alone, billing on, a small prepayment; one key restricted to the Gemini API. Save it with `(umask 077; cat > ~/.config/open-arbiter/staging/provider-key)`: paste, Enter, Ctrl-D. Never in the chat | a key that can spend | `wc -c` shows a length, no content |
| **K1** | `(umask 077; set -o noclobber; openssl rand -hex 32 > $K/ip-salt)` | local file | refuses to overwrite |
| **K2** | in `llm-proxy/`: `npx wrangler d1 create oja-llm-staging --location weur < /dev/null` | **changes state**: an empty database | its id goes into `llm-proxy/wrangler.toml` in this pull request. Name taken: `d1 list`, use its id |
| K3 | CI green; you approve the merge | repo only | `D` = the head of `main` |

## After the merge

| Step | Command | Effect | Expected; else |
| --- | --- | --- | --- |
| L0 | HEAD = origin/main = `D`, clean; CI on `D`; `npm ci`; `npm audit`; `npm run design -- --check` | read | as in earlier lists. Else stop |
| L1 | `curl` the arbiter's `/health`; full verify; save `$O/` and `$O/vendor`; `npx wrangler deployments list --env staging` in `sites/oja/` | read | the event count; Oja's version now: the undo target |
| **L2** | in `llm-proxy/`: `npx wrangler d1 migrations apply oja-llm-staging --remote --env staging` | **changes state**: two tables in the new, empty database | `d1 migrations list` shows none pending |
| **L3** | one at a time: `npx wrangler secret put PROVIDER_KEY --env staging < $K/provider-key`; `npx wrangler secret put IP_SALT --env staging < $K/ip-salt` | **changes state**: the first also makes an empty Worker | `npx wrangler secret list --env staging` shows both names |
| **L4** | `npm run deploy:llm -- staging --off` | **changes state**: the Worker, **switched off** | record the version |
| L5 | `curl $L/health`; a message to it with Oja's origin, with another origin, and with a made-up key | read; Google is not called | `open: false`, git `D`; "The free model is off at the moment." for each; no key, id or address in a reply |
| **L6** | `npm run deploy:llm -- staging` | **changes state**: on | `open: true` |
| L7 | the same with another origin, with a made-up key, over 64 KB | read; Google is not called | refused each time; the database has no row (`d1 execute … "SELECT COUNT(*) FROM calls"`) |
| **L8** | `npm run deploy:oja -- staging --files`; then at least 60 s | **changes state**: staging Oja, the old pages with the new files | `check-served`, the two pages byte for byte as before |
| **L9** | together: `check-served.mjs oja staging --watch`, and 5 s later `npm run deploy:oja -- staging` | **changes state**: the new pages | no file missing or of another version |
| L10 | `check-served.mjs oja staging`; `check-headers.mjs $O dist/oja-staging/_headers`; the older receipts with `VERIFY_ONLY=1` | read | `connect-src` names `$L` on the page with the chat only; all receipts valid |
| **L11** | one real deal without a key, in a browser, by me: two messages, two confirmations | **changes state**: about 10 calls on your key, one simulated deal in the log | receipt valid; 0 policy violations; the spend in the database = the sum of the log's lines |
| **L12** | `npm run deploy:llm -- staging --off`; one message in the browser; `npm run deploy:llm -- staging` | **changes state**: the kill switch, tried once for real | the chat says that the model is off and how to go on with a key; then it works again |
| L13 | full verify; the last 50 log lines | read | `ok`, `done`; no address, key or text of a message in the log |

**Stop** at the first unexpected result. Not between 01:55 and 02:10 UTC.

## Undo

| What | How |
| --- | --- |
| Stop the spending at once | `npm run deploy:llm -- staging --off`. If the computer is not at hand: Cloudflare dashboard, `oja-llm-staging`, Settings, `DAILY_USD` = `0`; or delete the key in Google AI Studio |
| L8, L9 (after a failed check, with your approval) | `(cd sites/oja && npx wrangler rollback <version> --env staging -y)`: after L9 to L8's version, never past it in one go |

## After it passes: your part

Open `$O/#assistant` in a private window and make one deal without a key. Read the note beside the chat: it tells visitors who sees what they type. Then the production list comes to you, with staging's numbers.
