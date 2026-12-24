# Multi-currency (NGN, USD, EUR, USDC): research and plan (decisions taken 24 Dec; slices 1, 2, 3a and 3b implemented)

## Owner's decisions (24 Dec 2026)

These override the proposals below where they differ.
- **MC1** The grid base is 1 cent for USD, EUR and USDC: USD and EUR 1, USDC 10,000 micro-units. NGN keeps ₦100.
- **MC2** USDC is native USDC on Base: `eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.
- **MC3** A listing's currency is fixed for its life; a new currency means a new sku.
- **MC4** The two demo listings are sesame (USD 45.00) and shea butter (USDC 12.50) under **Okapemi Provisions**, labelled as export prices.
- **MC5** Yes. The verifier keeps "no currency means NGN".
- **MC6** P5.7 goes first once the owner names the provider. Until then, multi-currency slice 1.
- Nothing on staging or production without a list the owner approves.
- **Release order (24 Dec):** Oja is deployed before the arbiter, so Oja can verify version 2 receipts before any are issued. Every list that ships both:
  - deploys Oja first;
  - checks the environment's earlier version 1 receipts on the new Oja (`VERIFY_ONLY=1 VERIFY_RECEIPTS=…`, read-only), then deploys the arbiter;
  - seeds the export listings last;
  - on undo, rolls back the arbiter first, then Oja.
  - Staging: `staging-3ab-commands.md`. Production: the same order, on A-approval.

## Slice 3b (Oja, the bridge, the network, the demo listings): done on branch `mc3b-oja-currency`, on top of 3a, local only

**Oja:**
- **`js/money.js`** is the one place amounts are shown or converted:
  - `formatAmount`: NGN unchanged ("₦94,400"); "$45.00" and "€45.00"; "12.50 USDC", with 2 to 6 decimals;
  - `toMinor`: exact, through decimal digits, and null for more decimals than the currency has;
  - `fromMinor`;
  - `receiptMoney`: a version 2 receipt's signed currency, id and decimals. No currency means NGN with 2 decimals (MC5).
- **`arbiter-client.js`** keeps its own exact converter, so it stays one file to copy. It sends `currency` only when it isn't NGN, so an NGN request is byte-for-byte what it was. A test checks that both decimal tables equal the arbiter's signed one.
- **`market.js`:**
  - items are grouped by sku and currency, so prices are never compared across currencies;
  - the negotiation's currency is the item's. An sku listed in several currencies needs the visitor to choose, otherwise the field `currency` is refused;
  - `max_total` with too many decimals is refused before anything is sent;
  - details, offers, receipts and the verifier use the item's currency. The verifier returns `currency`, `currency_id` and `currency_decimals`.
- **Page:**
  - amounts in their currency;
  - a currency badge on non-NGN items;
  - the budget field shows the chosen item's currency and its smallest step;
  - the verifier line names the currency, its id and its decimals.
- **Vendor page:** a currency select (NGN, USD, EUR, USDC); price labels and steps follow it; prices are converted exactly, and too many decimals are refused.
- **Actions:**
  - `negotiate` gains an optional `currency` (`enum`, runtime keywords only);
  - every amount is described "in the item's currency";
  - the `max_total` schema limit (10,000,000) is unchanged, since it is the mechanism's cap in major units for every currency.
- **Bridge:** `get_market_state` gives `currency_decimals`, and `verify_receipt` gives the currency, its id and its decimals.
- **Network:**
  - the wording says "in the item's currency", never convert;
  - rebuilt with the pinned `build_network.mjs` (from a `git archive` of `4eff5fc`), and `--check` passes;
  - upstream since the pin (`287d599`, 11 commits) changed only `docs/agentic_websites.md`.
- **Storefront:** no naira wording, so no change.

**Demo data:**
- `demo-catalog.json` gives a listing's `currency` (NGN when absent) and its amounts in major units.
- Okapemi Provisions has two new listings:
  - `sesame-25kg`, "Hulled sesame seed, 25 kg bag (export price)", USD 45.00, fixture floor 40.00;
  - `shea-butter-1kg`, "Unrefined shea butter, 1 kg tub (export price)", USDC 12.50, fixture floor 11.00.
- The seed converts amounts exactly (`minorOf`).
- Random floors are whole naira for NGN and whole cents otherwise (`FLOOR_UNIT`), in `FLOOR_RANGE`, at or below `maxFloor`.

**Browser check:** it adds a USD and a USDC deal by hand, wherever the market lists them, and skips them on one not seeded with them (staging, until its seed list). The amounts show in their currency in the offer, the confirmation and the receipt, and the verifier names the currency and decimals.

**Evidence** (each with its exit status):
- red: `mc3b-red.txt` (11 of 11 fail) and `mc3b-red-seed.txt`;
- green: `mc3b-green.txt`, `mc3b-green-seed.txt`;
- `mc3b-npm-test.txt`: 481 of 481;
- `mc3b-browser.txt`: the NGN offers unchanged (₦94,400, ₦96,000, ₦166,400, ₦169,600); USD $42.24 and USDC 11.68 receipts verified; 0 CSP violations;
- `mc3b-crosssite.txt`: OK;
- `mc3b-test-worker.txt`: 10 listings, and a second run changes nothing.

## Slice 3a (the arbiter API): done on branch `mc3a-api-currency`, local only

On 24 Dec the owner named slice 3 as the Oja work (formatting, the vendor's currency select, the verifier, the demo listings). That work needs the API planned here first: mandates in USD or USDC, amounts per currency's decimals, and receipts that carry their decimals. So the API is 3a, its own PR, and the Oja work is 3b on top of it.
- **Mandates:**
  - `currency` is optional, NGN when left out, and stored.
  - An sku listed only in other currencies gets 422 `currency_unavailable`. Nothing is written, and it doesn't count against the daily cap.
  - An sku nobody lists behaves as before.
- **Offers and outcomes** use the offer's own currency, not a join on the listing.
- **Receipts** are `version: 2`. The currency comes from the offer, with `currency_id` and `currency_decimals`. No verifier checks the version, and version 1 receipts verify as before. (Since 24 Dec the amounts in version 2 are `*_minor`, and readers choose by version: `docs/rpi/receipt-minor/plan.md`.)
- **MCP and REST:**
  - amounts are in major units per currency's decimals, with `currency_decimals`;
  - MCP `negotiate` takes `currency`;
  - `max_total` converts exactly through its decimal digits, and more decimals than the currency has are refused.
- **Tests:** `arbiter/test/api-currency.test.mjs` (red `evidence/mc3a-red.txt`, green `mc3a-green.txt`, 8 of 8). The slice 1 "USD-only sku gets no agreement" test now expects 422.
- **Other evidence:** `npm test` 467 of 467, `test:m2` 15 of 15, and `test:worker` (seed, e2e, concurrency), each with its exit status.

## Slice 2 (migration 0005, database rules, rollback test): done on branch `mc2-migration-0005`, local only

**Migration `arbiter/migrations/0005_currency.sql`** (expand only, no table rebuilt; in `REQUIRED_MIGRATIONS` and `lock.json`):
- It refuses a database holding a listing in a currency other than the four: the error is `currency_unknown_listing`, and nothing is applied or recorded. `premigrate-check.mjs` reports such a listing first.
- It adds `mandates.currency` and `offers.currency`, both `TEXT NOT NULL DEFAULT 'NGN'`. An older Worker names its columns and leaves these out, so its rows are NGN.
- Its triggers:
  - `listings_currency_known` and `mandates_currency_known` (`currency_unknown`);
  - `listings_currency_fixed`, `mandates_currency_fixed` and `offers_currency_fixed` (`currency_fixed`), which also fire through the listing upsert's `ON CONFLICT … DO UPDATE`;
  - `offers_currency_matches` (`currency_mismatch`): an offer's currency must equal its mandate's and its listing's. This also keeps offers to the four known currencies, so the plan's `offers_currency_known` would only repeat it.

**Code:**
- `core.js`:
  - offers store their currency;
  - `steps()` uses the offer's currency;
  - when two writes race, the losing upsert's database refusal becomes the same 409 `currency_fixed`, naming the currency that won. The read before the write stays, for the common case.
- **Owner's suggestion, taken:** `unitStep(ask, { currency })` and `maxFloor(ask, { currency })` take the currency by name. It is required and validated, with no default. A bare string, a missing or unknown currency, or the index that `map` passes all throw `(ask, { currency }): currency must be one of NGN, USD, EUR, USDC`. Every caller passes it, the seed included (NGN until slice 5).
- **Rebuild template:** dropping `mandates` drops its triggers. `offers_currency_matches` reads `mandates`, so the rename fails while it exists. `test/fixtures/rebuild-mandates.sql` therefore drops that trigger first and creates all three again, and AC-2.6 now compares the triggers before and after. Runbook R2 says this.
- **`m2-check.mjs`:**
  - Three of v0.1's own tests check v0.1's own migrations folder, not compatibility:
    - /health's "applied = latest";
    - "the last migration missing";
    - v0.1's rebuild template.
  - They are skipped by exact name (`scripts/m2-own-tree.mjs`). Each has a replacement that runs the real v0.1 code, and a test checks that each name occurs exactly once in the tag.
- **`e2e.mjs`:** it takes the expected migration from `REQUIRED_MIGRATIONS` instead of a fixed name.

**Tests** (red first: `evidence/mc2-red.txt`):
- `arbiter/test/migration-0005.test.mjs`:
  - the tree, the lock and the required list;
  - v0.0 data migrated with no row lost;
  - each trigger;
  - 200 rounds of two simultaneous upserts of a new sku in two currencies: exactly one wins, and the other gets `currency_fixed` naming the winner;
  - the XOF database refused;
  - the Worker storing offer currencies.
- `arbiter/test/m2/rollback-0005.test.mjs` runs the real v0.1 Worker (3.0.0) on a 0005 database:
  - its NGN deals equal HEAD's, and accept, the receipt and the chain all work;
  - it never offers a USD listing at stock 0;
  - its cross-currency offer is refused, leaving the mandate OPEN with nothing written;
  - its upsert can't make a USD listing NGN;
  - /health is ok;
  - writes are still refused below its own required level.
- `test:migrations-d1` check 6 does the same on wrangler's local D1: the triggers, the upsert, a cross-currency offer, and an XOF database stopping at 0005 with 0000 to 0004 recorded.
- `premigrate-check.test.mjs` adds the unknown-currency finding.

**Evidence** (`evidence/`, each with its exit status):
- `mc2-red.txt` (exit 1);
- `mc2-green.txt` (76 of 76);
- `mc2-npm-test.txt`;
- `mc2-test-m2.txt`;
- `mc2-migrations-d1.txt` (6 of 6);
- `mc2-test-worker.txt` (seed, e2e and concurrency);
- `mc2-ci-guards.txt`.

**For the staging list (slice 6):**
- the realistic rollback target is the Worker deployed there, not v0.1. Run `node arbiter/scripts/m2-check.mjs --ref <that commit>` first, and add any of its own-tree tests to `m2-own-tree.mjs` with a replacement.
- Order: migrate (0005), then deploy. The Worker from this slice requires 0005.

## Slice 1 (mechanism 4.0.0): done on branch `mc1-mechanism-4`

**Code:**
- `arbiter/src/mechanism.js` is 4.0.0:
  - a currency table, part of the signed `MECHANISM`;
  - steps per currency, computed in BigInt;
  - only listings in the mandate's currency are priced;
  - unknown currencies are refused;
  - NGN terms keys keep the 3.0.0 format.
- `arbiter/src/core.js`: a listing's currency must be one of the four; it is no longer silently NGN. A currency change on an existing listing is refused with 409 `currency_fixed` (README). Slice 1 enforced this by a read before the write; slice 2's migration 0005 makes it a database rule that also covers concurrent writes.
- ADR 0007 is new. ADR 0001 is amended with "Per currency".

**Tests:**
- `arbiter/test/mechanism-currency.test.mjs`:
  - the table;
  - the cross-currency bug, on fixed and random markets;
  - NGN equal to a frozen 3.0.0 on 20,000 markets;
  - steps and nesting per currency;
  - caps and refusals;
  - terms keys;
  - USDC exactness against a BigInt reference;
  - the one-deal, three-deal and list-price-change leakage bounds for USD, EUR and USDC.
- `arbiter/test/cross-currency.test.mjs`: through the arbiter.
- Version pins updated in `mechanism.test.mjs`, `seed-floors.test.mjs` and `core.test.mjs`.

**Evidence** (`evidence/`):
- `mc1-red.txt`: 15 of 18 failed against 3.0.0. The 3 USDC leakage tests pass under 3.0.0 too, because USDC's base equals the ₦100 base that 3.0.0 applied to every currency. Two of the 15 failures were mistakes in my own USDC cap and reference cases, corrected before the green run.
- `mc1-red-api.txt`: the bug through the arbiter. An NGN buyer got an offer from a USD seller, and `USDC` was stored as `NGN`.
- `mc1-red-currency-fixed.txt`: the MC3 test, red.
- `mc1-green.txt`: 56 of 56.
- `mc1-npm-test.txt`: 448 of 448.

`ci-guards.mjs m3` sees 3.0.0 → 4.0.0 and passes: no split-traffic deploy. Nothing is deployed.

Tier: **critical**. It touches money amounts, the pricing mechanism, signed receipts, a production migration and an arbiter deploy.

Target: implemented after the end-of-sprint production rollout, by 30 Dec 2026. ETH and BTC stay post-submission.

## Owner's scope (24 Dec)

- Currencies: NGN, USD, EUR and USDC (6 decimals).
- Amounts: integer minor units, int64.
- Currency is recorded on items, mandates and receipts, and signed into every receipt. Codes: ISO 4217, and CAIP-19 for USDC.
- The price grid has a base per currency. This is mechanism 4.0.0, with the leakage-bound proof and property tests per currency.
- Cross-currency deals are refused.
- Existing production receipts still verify as NGN.
- A migration, with a rollback test.
- One USD and one USDC demo listing.
- The verifier shows the currency.

## Research: what is true today

- **Listings already have a currency.** `listings.currency TEXT NOT NULL DEFAULT 'NGN'` (0000 baseline). `upsertListing` accepts any `^[A-Z]{3}$` and otherwise falls back to NGN (`core.js:312`), so `USDC` (4 letters) would silently become NGN today. The Oja vendor form always sends `NGN`.
- **Mandates and offers have no currency.** A mandate's `max_total_cents` is implicitly in the listing's currency, and `resolve` never compares currencies. Today a mandate could be priced against a listing in any currency: a latent cross-currency bug, unreachable only because every listing is NGN.
- **Receipts already sign a currency.** Since the first commit (`7a81755`), the receipt payload has `"currency": listing?.currency ?? "NGN"`, inside the signed canonical JSON. A staging receipt read on 24 Dec (`rct_o4x2X8dNosFwa8y6`) has `"currency": "NGN"`, `version: 1`.

  **So existing production receipts are not currency-less: they say `"NGN"`.** The plan keeps "a receipt with no currency is NGN" in the verifier anyway, for robustness.

  One flaw: the currency is read from the listing **at accept time**, not from the offer. If the listing's currency changed between resolve and accept, the receipt would be wrong. The plan fixes this.
- **The grid is NGN-shaped.** `unitStep` uses a fixed base of 10,000 minor units (₦100) × 2^k. That is $100 for USD cents and $0.01 for USDC micro-units. ADR 0001's proof is stated for "₦100 × 2^k". `LIMITS.maxCents` is 1e9 for every amount (₦10M).
- **Number safety.** D1 INTEGER is int64; JS Numbers are exact only to 2^53 − 1 (about 9.0e15). Today's largest intermediate is `ask × quantity` ≤ 1e9 × 1e4 = 1e13, which is safe. A USDC cap equivalent to ₦10M (about $10M) is 1e13 micro-units, so `ask × quantity` could reach 1e17. That is **not safe in Number arithmetic**.
- **The agent-facing surfaces assume naira everywhere:**
  - `market.js` `naira()`, and `verifyReceipt` returns `total: total_cents / 100`, which is wrong for 6 decimals;
  - the action schemas ("in naira", `max_total` maximum 10,000,000);
  - `mcp.js` ("for NGN: naira, not kobo");
  - the HOCON instructions, the bridge description, `fake-llm.mjs` and `browser_check.py`.
- **The storefront** sells NGN only and reads the market through Oja's bridge. It is unaffected beyond the wording.
- **USDC identifiers.** Circle's USDC contract-address page (read 24 Dec) lists mainnet USDC at:
  - Ethereum `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`;
  - Base `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.

  As CAIP-19: `eip155:1/erc20:0xA0b8…eB48` or `eip155:8453/erc20:0x8335…2913`. Settlement is simulated, so the id is a label. It must still be the real token's, because it is signed.

## Plan

### Mechanism 4.0.0 (`arbiter/src/mechanism.js`, still pure)

- `CURRENCIES`, a frozen table and part of the signed `MECHANISM` object:

| code | standard id | decimals | grid base (minor units) | max per unit and per total (minor units) |
| --- | --- | --- | --- | --- |
| NGN | `iso4217:NGN` | 2 | 10,000 (₦100, **unchanged**) | 1e9 (₦10M, unchanged) |
| USD | `iso4217:USD` | 2 | 5 ($0.05), proposed (MC1) | 1e9 ($10M) |
| EUR | `iso4217:EUR` | 2 | 5 (€0.05), proposed (MC1) | 1e9 (€10M) |
| USDC | `eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, proposed (MC2) | 6 | 50,000 ($0.05), proposed (MC1) | 1e13 ($10M) |

- `unitStep(ask, currency)` is the largest `base_c × 2^k` ≤ round_half_up(2.5% × ask), and `base_c` when 2.5% is below that. `maxFloor(ask, currency)`, `checkListing` and `checkMandate` take the currency and its caps.
- **Arithmetic in BigInt** inside `resolve` and `unitStep`, so `ask × quantity` and `ask × 250` are exact at every cap. Every output is at most the mandate's maximum, ≤ 1e13 < 2^53, so it leaves as an exact Number. JSON stays integers.
- **NGN is unchanged.** NGN prices under 4.0.0 equal 3.0.0's for every input. A property test checks this on random inputs, with the 3.0.0 code kept as a test oracle.
- **Cross-currency:** `resolve` considers only listings whose currency equals the mandate's. Unknown currencies are refused by `checkListing` and `checkMandate`.

### The proof, per currency

ADR 0007 records the design; ADR 0001 is amended to state its proof per currency.
- Within a currency `c`, every step is `base_c × 2^k`. So steps nest, and ADR 0001's argument holds unchanged with ₦100 replaced by `base_c`: any number of deals narrows a floor to no less than the smallest step used, and the buyer's maximum to no less than `g`.
- A floor is sealed in exactly one currency, for its whole life (MC3: a listing's currency cannot change; a new currency needs a new sku). So no observation in another currency relates to it. There are no exchange rates anywhere, so there is no cross-currency inference to bound.
- The relative bound is the same in every currency: 1.25 to 2.5% of the unit list price, for asks ≥ 40 × `base_c`.
- **Property tests:** the existing suite in `arbiter/test/mechanism.test.mjs` (leakage at q = 1, 2, 3, no-deal cases, nesting across asks, cut-off refusals) runs once per currency with that currency's base and caps. Added tests:
  - the USDC cap (1e13 at quantity 10,000, exact);
  - mixed-currency listing sets never price across currencies;
  - NGN equals 3.0.0.

### Migration 0005 (expand only, M2-compatible)

- Columns:
  - `mandates.currency TEXT NOT NULL DEFAULT 'NGN'`;
  - `offers.currency TEXT NOT NULL DEFAULT 'NGN'`.

  The previous Worker names columns in every INSERT and omits these, so its rows are NGN, which is correct for it.
- Database-enforced rules (invariant 10), as triggers, so no table rebuild:
  - `listings_currency_known`, `mandates_currency_known`, `offers_currency_known`: insert or update only with NGN, USD, EUR or USDC;
  - `listings_currency_fixed`: an update that changes a listing's currency aborts;
  - `offers_currency_matches`: an offer's currency must equal its mandate's and its listing's.
- Added to `REQUIRED_MIGRATIONS` and `migrations/lock.json`. A test shows each trigger refuses what it must.
- **Terms key:** NGN keeps today's format, so existing `UNIQUE (buyer_key, terms_key)` rows still block identical NGN terms. Other currencies append `|<code>`.
- **Rollback test:**
  - `npm run test:m2` runs each release tag's tests (v0.1 included) on a database migrated to 0005.
  - A new test runs the previous Worker's code (the last tag) on a 0005 database holding a USD and a USDC listing with stock 0. It never offers them, and its NGN deals are unchanged.
  - `test:migrations-d1` runs 0005 through wrangler's local D1: empty, seeded, rebuilt.
- **Rollback runbook:**
  1. Set every non-NGN listing's stock to 0.
  2. Wait out the 15-minute offer lifetime.
  3. Roll back the Worker.

  The columns and triggers stay, since expand-only means nothing to undo. A database restore uses the Time Travel bookmark taken by `migrate:arbiter`, which applies nothing without one.

### Arbiter API (`core.js`, `index.js`, `mcp.js`)

- **Mandates:** `currency` is optional, NGN by default for old clients. If no listing of the sku exists in that currency, the answer is 422 `currency_unavailable`. It is checked before the insert and does not count against the daily cap; the catalogue is public, so this reveals nothing.
- **Offers** store the mandate's currency.
- **Receipts:** the receipt takes its currency from the **offer**, which fixes the accept-time read. Receipt `version: 2` adds `currency_id` (the standard id) and `currency_decimals`. `currency` stays the code, as in v1. The signed `mechanism` object is 4.0.0 with the currency table.
- **Verification** is unchanged: a signature over the canonical payload with the pinned key. Version 1 receipts verify exactly as before.
- **The catalogue** gives `currency`, `currency_decimals` and the list price in major units. MCP and REST descriptions say "major units of the item's currency".
- Field names keep `_cents` (minor units) for compatibility. This is documented. (Receipts no longer do, from version 2: `docs/rpi/receipt-minor/plan.md`.)

### Oja, the bridge, the network and the storefront

- **Formatting:** one `formatAmount(minor, currency)`. NGN, USD and EUR use `Intl.NumberFormat` with the currency. USDC shows as "12.50 USDC", trailing zeros trimmed to at least 2 of its 6 decimals. Every `naira()` call site moves to it.
- **Actions:**
  - amounts are in major units of the item's currency, with at most `decimals` decimal places; more is refused with a message;
  - conversion to minor units goes through a decimal string, never `x × 10^d` in floating point;
  - `negotiate` gains an optional `currency` (enum NGN, USD, EUR, USDC; invariant 7 keywords only), required only when an sku is listed in more than one currency;
  - the `max_total` maximum becomes a per-currency check in code, since the schema allows a single number.
- **The verifier** (page, `verify_receipt` and the bridge copy) shows the currency and the amount in it. A receipt without `currency` shows as NGN.
- **The vendor page** gets a currency select.
- **Wording:** the network HOCON says "in the item's currency"; `fake-llm.mjs` and `browser_check.py` add a USD deal and check the receipt shows USD.
- **CSP:** no change.
- **The storefront:** wording only.

### Demo data

`demo-catalog.json` gains `currency` per listing (NGN by default) and amounts in major units with decimals. MC4 proposes two new listings on new skus, for the existing invented seller Zuvaleko Grains:
- `sesame-export-25kg` in USD at $45.00;
- `shea-butter-1kg` in USDC at 12.50.

Staging floors are fixtures; production floors are random, in `FLOOR_RANGE`, per currency.

## Acceptance

- No cross-currency offer can exist. Database triggers and `resolve` both refuse it, and a test tries each path.
- NGN prices are bit-identical to 3.0.0.
- The leakage property tests pass per currency.
- The USDC 1e13 caps are exact.
- A real production v1 receipt (`rct_VJXtQOeDgBoOXDVB`, public, committed as a fixture) verifies against the pinned production key in the new verifier and shows NGN.
- v2 receipts sign `currency`, `currency_id` and `currency_decimals`. Changing any of them breaks the signature (test).
- `test:m2`, `test:migrations-d1`, the rollback test, `npm test`, the browser check (a USD deal, 0 CSP violations) and the two-site check all pass.

## Slices

Each slice starts with failing tests.
1. Mechanism 4.0.0, ADR 0007 and the ADR 0001 amendment: about 4 h.
2. Migration 0005, its triggers and the rollback test: about 3 h.
3. Arbiter API and receipts v2: about 3 h.
4. Oja, the bridge, the network and the tests: about 4 h.
5. Demo catalogue and seed: about 1 h.
6. Staging, in two lists: migration 0005 with mechanism 4.0.0 (`staging-0005-commands.md`, run 24 Dec), then Oja, the arbiter's slice 3a and the seed, in that order (`staging-3ab-commands.md`).
7. Production, on A-approval, in the same order: Oja, then migration 0005 and the arbiter, then the seed. The production migration is manual and owner-approved (invariant 14).

That is about 15 h of work plus the two deploy lists, inside 24 to 30 Dec together with P5.7.

## Decisions for you

- **MC1 Grid bases.** USD and EUR 5 cents, USDC 50,000 micro-units ($0.05), all near ₦100 in value; or 1 cent, a finer grid on items under $2.
- **MC2 USDC chain.** Base, `eip155:8453` (proposed: it is where agent payments such as x402 use USDC), or Ethereum mainnet, `eip155:1`.
- **MC3** A listing's currency is fixed for its life; a new currency means a new sku (proposed, and needed for the per-currency proof).
- **MC4** Demo listings: the two above, or others you name.
- **MC5 Premise.** Production v1 receipts already sign `"currency": "NGN"`. Is the requirement then "v1 receipts keep verifying and show NGN"? The plan does that, and also treats a missing currency as NGN.
- **MC6 Order.** If P5.7 and multi-currency don't both fit by 30 Dec, which goes first?
