# Open Arbiter + Oja

**Open Arbiter** is shared infrastructure for the [Open Agentic Web](https://worldwideagenticweb.org): a deterministic, sealed-bid negotiation service that any agentic website can use to strike a fair deal for its visitor and hand back a signed, verifiable receipt.

**Oja** ("market" in Yoruba) is its first agentic website: buyers tell an assistant what foodstuff they need from Lagos market sellers, and the arbiter settles the price.

It implements the pattern in Cognizant AI Lab's [How AI Agents Can Negotiate and Transact on the Open Agentic Web](https://www.cognizant.com/us/en/ai-lab/blog/ai-agent-negotiation-open-agentic-web): agents discover and coordinate, deterministic code decides.

## Try it in two minutes

| Page | What it is |
| --- | --- |
| [Oja](https://oja-production.openarbiter.workers.dev/) | The market: two agents, or by hand |
| [Tundolari Foodstuff](https://tundolari-foodstuff.pages.dev/) | A seller's own shop, whose assistant asks Oja's agents |
| [OpenArbiter](https://open-arbiter-production.openarbiter.workers.dev/) | The service that sets the price and signs the receipt |

The sellers and prices are invented, and no money moves.

**1. Make a deal without a key.** On Oja, under **Haggle by hand**, choose "Ofada rice (rice-50kg)": **1** bag, within **48** hours, at most **85,000** naira. Press **Seal and negotiate**. You get two offers, between ₦78,400 and ₦84,800. Press **Accept**, then **Accept and settle**. The receipt says "Signature verified".

**2. Let the agents do it.** Under **AI model settings**, paste a key from [Google AI Studio](https://aistudio.google.com/apikey). The page fills in a fast model, `gemini-3.5-flash-lite`. Then type:

> I need 2 bags of rice within 48 hours and won't pay more than 170,000 naira in total.

- After perhaps 20 to 30 seconds a dialog asks "Send this sealed bid to the arbiter?" Press **Seal and negotiate**.
- Two offers come back, between ₦156,800 and ₦169,600. Type "Accept the cheapest offer."
- The next dialog asks "Accept this offer?" Press **Accept and settle** for the signed receipt.

Your key stays in your browser and goes only to the provider you chose, which also sees what you type. A message has 90 seconds, so a slow model may not finish. If a message fails, the page says whether your bid or purchase went through.

**3. Let another site ask.** On Tundolari Foodstuff, with your key there too, type "What does rice cost on Oja today?" A card shows what will be sent. Oja's agents answer only if you allow it.

**4. Check a receipt without us.** You need git and Node 22 or later, and nothing to install. Use your own receipt's number, or this one:

```shell
git clone https://github.com/maxchichar/open-arbiter && cd open-arbiter
curl -s https://open-arbiter-production.openarbiter.workers.dev/v1/receipts/rct_VJXtQOeDgBoOXDVB > receipt.json
node arbiter/scripts/verify-receipt.mjs receipt.json
```

The last command uses no network. It prints `VALID`, the seller, the item and the total. Change one digit in `receipt.json` and it prints `NOT VALID`.

**If something is refused:** the same item, quantity and time can be negotiated only once from one address, so change the quantity or the hours, not only the maximum. A seller that has sold out makes no offer.

## Why

Letting two LLMs haggle leaks private limits, accepts bad prices and exceeds authority. Here:

- The **seller** seals a lowest price per unit. It lives only in the arbiter's database.
- The **buyer** seals a highest total. The page sends it to the arbiter and keeps it out of page state and tool results; sellers never see it. If you type it in the chat, the AI provider you chose (on your own key) sees it.
- The **arbiter** (plain JavaScript, no model) offers the Nash bargaining midpoint of the overlap, capped at list price and placed on a **price step of ₦100 × 2^k per unit, the largest at most 2.5% of the unit list price** (so 1.25–2.5%; steps of different list prices nest), filtered by delivery deadline and stock, ranked by price then delivery. With no overlap on the step grid it says "no agreement".
- **Bounded leak:** neither limit is ever returned. An agreed price depends on a seller's floor only through which price step it falls in, at every quantity, so any number of deals narrows a floor to no less than one price step (and the buyer's maximum to one step of the total). Property tests in `arbiter/test/mechanism.test.mjs` check this.
- **Bounded leakage, whatever the number of deals:** an agreed price narrows a seller's floor to one price step and no further, however many deals anyone makes (ADR 0001). The same terms (item, quantity, deadline, sellers) can be negotiated once per buyer, so changing only the budget is refused. A daily cap per item per address (20 by default) limits load; it is not what protects prices.
- **Accountability:** every step goes into a hash-chained audit log; receipts are signed with ECDSA P-256 and can be verified by anyone with the public JWKS. Oja verifies them in the browser against the arbiter key pinned in the site (`js/config.js`), not against a key the arbiter serves at the time.
- **Humans stay in charge:** sealing a bid and accepting an offer are `irreversible` site actions, so the runtime asks the visitor before either happens.

## Layout

```
arbiter/                Cloudflare Worker + D1
  src/mechanism.js      pure pricing rules (no I/O)
  src/core.js           mandates, sealed listings, offers, receipts, audit chain
  src/mcp.js            MCP server (tools: list_catalog, negotiate, accept_offer, get_receipt, verify_receipt)
  src/index.js          REST API + /mcp + /.well-known/jwks.json, CORS
  migrations/           numbered D1 migrations (ADR 0005); lock.json pins their hashes
  src/page.js           the public page at the root (browsers only; programs get JSON)
  public/ui/            that page's files; verify.js is the receipt verifier, shared with the offline command;
                        mechanism.js is a built copy of src/mechanism.js for the page's deal instrument and hunt (deal.js)
  scripts/              seed.mjs (demo sellers), e2e.mjs, keygen.mjs, verify-receipt.mjs (offline)
  test/                 unit tests on node:sqlite
sites/oja/              the agentic website (static)
  agent-manifest.json, oja_market.hocon -> oja_market.network.json, links.json
  site-actions.js       website_get_market_state / negotiate / accept_offer / verify_receipt
  bridge/               shares catalogue + receipt checks with any other agentic site
  js/arbiter-client.js  reusable browser SDK: copy it into any site to use the arbiter
  vendor.html           seller console to seal prices
  runtime/              browser runtime from the agentic-web repo's agentify skill (Apache 2.0)
  tests/                Node tests, scripted LLM, headless browser check
sites/tundolari/        a seller's storefront (demo), a second agentic site that asks Oja (Sprint 1)
  tundolari_shop.hocon  one agent: website_get_shop_facts, and Oja's network as a partner
  tests/                Node tests, the two-site browser check (cross_site_check.py)
```

## Run locally

Needs Node 22+.

```shell
npm install
cd arbiter
printf 'ADMIN_TOKEN=dev-admin-token\nBUYER_SALT=dev\nDEV=1\n' > .dev.vars   # DEV=1: local only, lets the arbiter generate its signing key
npx wrangler d1 migrations apply open-arbiter --local
npx wrangler dev --local --port 8787 &
node scripts/seed.mjs http://127.0.0.1:8787 dev-admin-token http://127.0.0.1:8080
node scripts/e2e.mjs http://127.0.0.1:8787
cd ..
node <agentic-web>/skills/agentify-website/scripts/serve_site.mjs sites/oja --port 8080
```

The demo sellers are invented. The lowest prices in `arbiter/scripts/demo-catalog.json` are public fixtures for local runs, CI and staging only, so nothing sealed there is secret. For any other arbiter, production included, the seed makes random ones between 80% and 92% of the list price and keeps them nowhere but in the arbiter's database. Randomness needs room: at a list price of ₦499 or less that range (capped at the highest allowed floor) holds a single whole-naira value, so the floor is deterministic and anyone can work it out from this code; at ₦760 or less every possible floor falls in one price step, so deal outcomes are predictable. Every demo item is priced far above both (the cheapest is ₦50,000), and `arbiter/test/seed-floors.test.mjs` checks it.

Open `http://127.0.0.1:8080/?arbiter=http://127.0.0.1:8787` (the `?arbiter=` override works only on a page served from this machine), add an Otari or OpenRouter key under **AI model settings** (or use **Connect with Otari (US)** or **(EU)**, for your Otari account's region, which signs you in to Otari and saves a key you approve, with nothing to paste), and try "I need 2 bags of rice within 48 hours and won't pay more than 170,000 naira in total." Sellers sign in at `/vendor.html` with a key from `arbiter/.seed-keys.json`.

Linked site: the Tundolari Foodstuff storefront (`sites/tundolari/`, a demo seller) calls Oja's network, `http://127.0.0.1:8080/oja_market`. Serve it on another host name, so the runtime's loopback key cookie does not reach Oja: `node <agentic-web>/skills/agentify-website/scripts/serve_site.mjs sites/tundolari --port 8081 --open-as localhost`, and open `http://localhost:8081/`. Asked for prices, its assistant first shows a card with Oja's name, host and the first 140 characters of the request; nothing reaches Oja unless the visitor allows it, and **Always allow** skips the card for Oja's host until the page is reloaded. The request is told never to hold names, emails, phone numbers or a price limit, but the runtime does not filter it, so the visitor checks it on the card. Oja's network then runs in the storefront's page on the visitor's own key, with only what Oja's bridge shares with that page (the catalogue, and receipt checks for the listed storefront origins), and a call costs more than the card's token estimate. Buying stays on Oja's page. `node arbiter/scripts/worker-harness.mjs --port 8787 crosssite` runs the two-site check in Chrome and Firefox.

CI: `.github/workflows/ci.yml` runs all of the checks below on every push and pull request, without any Cloudflare credential (P1.3). `node arbiter/scripts/worker-harness.mjs --port 8787 browser` runs the browser check the way CI does (needs `AGENTIC_WEB=<clone at the pin>` and `pip install --require-hashes -r sites/oja/tests/requirements.txt`).

The arbiter's own page is at its root, `http://127.0.0.1:8787/` in a browser: a deal you work yourself, a hunt for its sealed limit, a receipt check, the log with its latest checkpoint, and three ways to use it (ADR 0008). A program that reads the same address gets JSON. `node arbiter/scripts/worker-harness.mjs page` checks it in Chrome and Firefox.

Tests: `npm test` (unit, property and page tests; no network). `npm run test:worker` runs seed, e2e and concurrency checks against an isolated `wrangler dev`. The browser check (`sites/oja/tests/browser_check.py`) drives the real page with a scripted LLM (`tests/fake-llm.mjs`), so it needs no key. It applies the page CSP from `_headers` and fails on any CSP violation.

## Deploy on Cloudflare

There are two environments, `staging` and `production`, each its own Worker (`open-arbiter-staging`, `open-arbiter-production`) with its own D1 database, KV namespace, secrets and signing key. The top level of `arbiter/wrangler.toml` is for local development only. The full runbook (migrations, rollback, restore, key rotation) is being written in Phase 1. For one environment, here `staging`:

```shell
cd arbiter
npx wrangler d1 create open-arbiter-staging                      # paste the id into [[env.staging.d1_databases]]
npx wrangler kv namespace create AUDIT_ANCHOR --env staging      # paste the id into [[env.staging.kv_namespaces]]
(cd .. && npm run migrate:arbiter -- staging)                    # bookmark, premigrate check, then apply (runbook R3)
npx wrangler secret put ADMIN_TOKEN --env staging
npx wrangler secret put BUYER_SALT --env staging
node scripts/keygen.mjs --out ~/keys/open-arbiter-staging.jwk    # outside the repo; one key per environment
npx wrangler secret put ARBITER_SIGNING_JWK --env staging < ~/keys/open-arbiter-staging.jwk
cd .. && npm run deploy:arbiter -- staging --files               # first: the live page stays, the new page's files come (runbook R8)
npm run deploy:arbiter -- staging                                # a minute later: the new page. Refuses without an environment
```

`wrangler deploy` fails while a required secret is unset (`secrets.required`). `npm run deploy:arbiter` refuses to run without `staging` or `production` and while that environment's ids are placeholders. Production also needs `--confirm-production`.

Then pin the environment in `sites/oja/environments.json`: its arbiter origin as `arbiter_url`, and the output of `node arbiter/scripts/pubkey.mjs < ~/keys/open-arbiter-staging.jwk` in `keys` (after a rotation the old key stays there with a `retired_at`, and `deploy:arbiter` passes it to the Worker too; runbook R5; a key may never be pinned in both environments). `npm run build:oja -- staging` writes `dist/oja-staging/`: the site with that URL and those keys in `js/config.js`, `"open_arbiter"` in `agent-manifest.json` and every `connect-src` in `_headers`. It refuses an environment without a URL or keys, and checks the three agree. `sites/oja/` itself stays the local-development site. Rebuild the network if you changed the HOCON (`node <agentic-web>/skills/agentify-website/scripts/build_network.mjs oja_market.hocon --manifest agent-manifest.json` from `sites/oja`) before building. The storefront: `npm run build:tundolari -- staging` writes `dist/tundolari-staging/` with Oja's staging address from `sites/tundolari/environments.json`, and `npm run deploy:tundolari -- staging` publishes it to the Pages project `tundolari-foodstuff-staging` on its production branch (`--branch main`), served at `https://tundolari-foodstuff-staging.pages.dev`, the one address Oja's staging `bridge_callers` holds. The `cross-site` workflow (run by hand) checks the deployed pair from a GitHub runner in Chrome, Firefox and WebKit. Seed a staging arbiter with `node arbiter/scripts/seed.mjs <arbiter-url> <ADMIN_TOKEN> <oja-url>`. `_headers` sets the CORS headers, the coded-tool worker's CSP and a strict page CSP: scripts only from the site, no inline script or eval, no framing, and network access only to the site, the arbiter, the AI providers listed in the assistant's settings (Connect with Otari exchanges its sign-in code for a key on its region's API host, `api.otari.ai` or `eu.api.otari.ai`, both already providers). A custom "Provider URL" outside that list is blocked by the CSP.

## Use the arbiter from your own site

**Start with [the quickstart](docs/quickstart.md):** a local arbiter, a deal by JavaScript, HTTP or MCP, a receipt you check yourself, and a page for your own site. `arbiter/test/quickstart.test.mjs` runs its code. Details:

- **Browser:** copy `sites/oja/js/arbiter-client.js`; register `negotiate` and `accept_offer` as `irreversible` site actions so the runtime confirms them. The client keeps buyer tokens out of page state and agent context.
- **MCP:** list `{"url": "https://<arbiter>/mcp", "tools": ["list_catalog", "negotiate"]}` in an agent's `tools`. Note that over MCP the `buyer_token` is returned to the caller. What `/mcp` refuses as a whole (no JSON, too many messages, too many requests) is a JSON-RPC error whose `data.error` is the code below.
- **Currencies (mechanism 4.0.0, ADR 0007):**
  - Each listing and each mandate has one currency: NGN, USD, EUR or USDC (on Base). There are no exchange rates, so a mandate is priced only against listings in its own currency.
  - `POST /v1/mandates` takes an optional `currency`, NGN when left out. An sku listed only in other currencies is refused with 422 `currency_unavailable`.
  - REST and MCP amounts are in major units of the item's currency, with `currency_decimals` (2, or 6 for USDC). Fields ending in `_cents` (REST input and outcomes) are minor units of that currency, whatever it is.
  - Receipts are `version: 2`. They add `currency_id` (ISO 4217, or CAIP-19 for USDC) and `currency_decimals`, and their amounts are `total_minor`, `list_total_minor`, `unit_step_minor` and `grid_step_minor`: minor units of that currency (kobo, cents, or micro-units for USDC), so divide by 10^`currency_decimals`. A version 1 receipt has `currency: "NGN"`, names its amounts `total_cents` and so on, and verifies as before. Read the amounts by `version`.
- **Peer network:** call `https://<oja-site>/oja_market` from your network; Oja's bridge shares `get_market_state` with every origin, and `verify_receipt` only with the storefronts listed in `sites/oja/environments.json` (`bridge_callers`, exact origins).

## Check a receipt yourself, offline

```shell
node arbiter/scripts/verify-receipt.mjs receipt.json              # exit 0 valid, 1 not valid, 2 couldn't check
```

`receipt.json` is what `GET /v1/receipts/<id>` or an accepted offer returns: `{ "receipt": …, "signature": …, "key_id": … }`. The command uses no network and has no dependency. By default it trusts the production keys pinned in this repository; `--env staging` uses staging's, and `--keys keys.json` a key set you saved from an arbiter's `/.well-known/jwks.json`. `--json` prints the verdict for a program.

It verifies both receipt versions in all four currencies. "Valid" means that the holder of that key signed exactly this record while the key was in use. It doesn't mean that anyone paid or delivered. The code is one file, `arbiter/public/ui/verify.js`. The arbiter's page runs the same file in your browser, with the keys that the arbiter publishes.

## Error codes

Every error is JSON `{"error": "<code>", "message": "...", "request_id": "..."}` with the status below. Branch on `error`; `message` is for people and may change. `request_id` is also the `x-request-id` header, and it finds the request's line in the arbiter's logs. The registry is `arbiter/src/errors.js`.

| Code | Status | Meaning |
| --- | --- | --- |
| `invalid` | 400 | The request's fields are missing, malformed or out of range; the message says which. |
| `invalid_json` | 400 | The request body is not JSON. |
| `unauthorized` | 401 | The admin token or vendor key is missing or wrong. |
| `not_found` | 404 | No such route, mandate, offer or receipt, or the buyer token does not match. |
| `unknown_tool` | 404 | An MCP tools/call named a tool this server does not have. |
| `method_not_allowed` | 405 | The route exists but not for this HTTP method. |
| `already_settled` | 409 | The mandate already has an accepted offer. |
| `offer_closed` | 409 | The offer is no longer open; nothing changed. |
| `out_of_stock` | 409 | The seller no longer has the stock for this offer; nothing changed. |
| `identical_terms` | 409 | These exact terms were already negotiated by this caller; changing only the budget is not allowed. |
| `token_reused` | 409 | This buyer secret already belongs to a negotiation with other terms or budget. |
| `currency_unavailable` | 422 | No seller lists this item in that currency; it is listed in another one (see the catalogue). Nothing was written, and the attempt does not count against the daily limit. |
| `item_unavailable` | 422 | No seller lists this item, or `vendor_ids` names a seller that doesn't (see the catalogue). Nothing was written, and the attempt does not count against the daily limit. |
| `quantity_over_limit` | 422 | The bid asks for more units than this arbiter allows in one negotiation; `max_quantity` in the answer (and `GET /`) says how many. Nothing was written, and the attempt does not count against the daily limit. |
| `currency_fixed` | 409 | This listing already has another currency; a listing keeps its currency for life, so list a new sku. Nothing changed. |
| `seller_key_taken` | 409 | Admin only: this seller_key belongs to a seller with another API key, or the API key to another seller; nothing changed. |
| `offer_expired` | 410 | The offer's 15 minutes have passed. |
| `too_large` | 413 | The request body is over 64 KB. |
| `rate_limited` | 429 | The caller reached the daily negotiation cap for this item (20 by default; GET / lists it). Load protection; identical terms are refused separately. |
| `rate_limited_ip` | 429 | Too many requests from this address in the last minute (quota protection); retry after the retry-after header's seconds. |
| `internal` | 500 | An unexpected error. Whether a write happened is unknown; the request_id identifies it in the logs. |
| `misconfigured` | 500 | The deployment is missing its signing key or its database migrations; nothing was written. |
| `busy` | 503 | The audit log is busy with concurrent writes; nothing was written. Retry shortly. |
| `audit_rewound` | 503 | The KV anchor and D1 disagree. Inspect the incident before acknowledging the rewind. |
| `db_unavailable` | 503 | /health: the database did not answer SELECT 1. |
| `schema_outdated` | 503 | /health: the database has no migrations table; it was never migrated. |
| `migrations_pending` | 503 | /health: a migration this Worker needs is not applied; it refuses writes until it is. |
| `key_missing` | 503 | /health: no ARBITER_SIGNING_JWK secret, so the arbiter cannot sign receipts. |
| `key_invalid` | 503 | /health: ARBITER_SIGNING_JWK is not a private P-256 JWK, or ARBITER_VERIFY_KEYS is malformed. |
| `key_retired` | 503 | /health: the signing key is listed as retired and its retired_at has passed, so the arbiter refuses to sign. |
| `key_dev_in_deployed_env` | 503 | /health: DEV=1 is set in staging or production; it must never be deployed. |

## Limits (honest list)

- Settlement is simulated; no money moves. Payments, delivery and disputes are out of scope.
- An agreed price narrows each side's limit to one price step (₦100 × 2^k per unit, 1.25–2.5% of the unit list price). That is the designed, bounded leak, and it holds however many deals are made, also across list-price changes (then with the smallest step used); "no agreement" reveals only that the step-aligned zones did not overlap. One step is reachable: enough deals can pin a floor to its step. A seller's lowest price may not fall inside the partial step just under its list price: it must be at most the last whole step at or below the list price (for ₦90,000, step ₦1,600: at most ₦89,600), and the arbiter names that limit when it refuses one (`docs/decisions/0001-price-leakage-policy.md`).
- Whatever the visitor types in the chat, including a maximum, goes to the AI provider they chose.
- The page's Content-Security-Policy lets the assistant reach only the AI providers listed in its settings (Otari, Google AI Studio, Groq, OpenRouter, OpenAI, Anthropic). Connect with Otari signs in on the same hosts as Otari's models, `api.otari.ai` (US) and `eu.api.otari.ai` (EU), so it needs no other origin. Connect with Otari saves the new key in this browser like a pasted key, so any script on the site could read it; the CSP allows only the site's own scripts. A custom Provider URL, including a local model server, is blocked by the browser; the settings panel says so and names the allowed providers. The list comes from the pinned runtime (`sites/oja/runtime/ui.js`), and `sites/oja/tests/csp.test.mjs` keeps `connect-src` in `sites/oja/_headers` equal to it.
- NVIDIA models: use them through OpenRouter (Connect with OpenRouter or an OpenRouter key, then an `nvidia/…` model such as `nvidia/nemotron-3-super-120b-a12b`). That is the supported route; no NVIDIA model has been run with Oja's network yet. NVIDIA's own endpoint, `integrate.api.nvidia.com`, is not offered: on 23 Dec 2026 its CORS preflight allowed only `https://build.nvidia.com`, and only the `Authorization` and `Content-Type` headers, so a browser on any other site cannot call it. Oja has no relay that would pass a visitor's key through its own server.
- The daily negotiation cap (20 per item per address, 5 on production for the judging period in January 2027, `MANDATES_PER_ITEM_PER_DAY`) and the identical-terms lock key on a salted hash of the caller's address: an IPv4 address, or an IPv6 /64 network, because one home or phone has at least a whole /64 to itself. They exist to limit load, not to protect prices: the one-step leakage bound holds for any number of deals, so a prober with many addresses gets more negotiations but learns no more than one step. Shoppers behind one shared address (carrier-grade NAT, common on Nigerian mobile networks) share the cap, which is why it is 20 and not 3.
- One bid may ask for at most 10 units (`MAX_QUANTITY_PER_MANDATE`; `422 quantity_over_limit`), so that no single deal empties a demo listing. It applies to every listing of an arbiter, because all of them are demo listings today. With the daily cap, one address takes at most 50 units of an item a day on production; several addresses together can still empty a listing.
- Quota protection (Cloudflare Free plan). Workers: 100,000 requests a day and 10 ms of CPU per request; past the daily limit Cloudflare answers with **Error 1027** until 00:00 UTC, before the arbiter runs. D1: 5 million rows read and 100,000 rows written a day; past either, every query fails until 00:00 UTC, so the arbiter answers `500 internal` (and `/health` `503 db_unavailable`) for the rest of the UTC day. To keep one client from spending that: each IP gets 100 requests a minute (`429 rate_limited_ip`, with `retry-after`; an IPv6 /64 counts as one IP), and a bid on an item that nobody lists writes nothing (`422 item_unavailable`), counted per Worker instance and, where the Workers rate-limiting binding is available, per Cloudflare location (`/health` says which in `rate_limit`). Both counts are approximate, and many addresses together (a botnet, or somebody with many IPv6 networks) can still spend the daily quotas; shared addresses (carrier-grade NAT) share one allowance. Public reads are bounded: the catalog returns at most 100 listings a page (`next` continues it), and full chain verification (`/v1/audit/verify`) needs the admin token.
- The arbiter is a trusted third party. Its code is open and deterministic, and its receipts are verifiable, but its operator can see sealed limits.
- Seller identity is a key issued by the arbiter's admin; there is no KYC or NANDA Index verification yet.
- Demo sellers and prices are illustrative, not market data.
- One global, hash-chained audit log orders every write, so writes are serialized: concurrent writers that collide retry with backoff, and under sustained load they see `503 busy`. Per-mandate chains (anchored to a global chain of heads) or a Durable Object that owns the log are the scaling path; neither is built.

Apache 2.0.
